import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Checkbox, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { DatePickerModal, en, registerTranslation, zh } from 'react-native-paper-dates';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RequireAccess } from '@/src/features/access/guards';
import { accessColors as c } from '@/src/features/access/ui';
import {
  borrowPlan, defaultPipes, isLocksMoved, leftToSend, lineKgError, loadedGrams, maxPipes, phoneError, pipesError, postedNotice, postMissing, releasePlan,
  takeFrom, type OptionLine, type PhotoSide, type ReleasePlan,
} from '@/src/features/dispatch/dispatch-logic';
import { dispatchRepository, useDispatchOptions, usePhotoUrls, usePostDispatch, useSaveDispatch } from '@/src/features/dispatch/hooks';
import type { DispatchInput } from '@/src/features/dispatch/repository';
import { formatLongDate, fromIsoDate, toIsoDate } from '@/src/features/receiving/services/receiving-format';
import { groupInt, kgText, pipesText, sizeTitle } from '@/src/features/sales/order-logic';
import { SelectBox } from '@/src/features/sales/order-ui';
import { flowStyles as f } from '@/src/features/slitting/ui';
import { useText } from '@/src/i18n/language';
import { errorText, SAVE_CONNECTION_ERROR } from '@/src/lib/errors';
import { useBackTo } from '@/src/lib/use-back-to';
import { useFreshFormKey } from '@/src/lib/use-fresh-form';
import { uuid } from '@/src/lib/uuid';

registerTranslation('en', en);
registerTranslation('zh', zh);

/**
 * New dispatch (docs/41 FR-DSP-007 to 011; SAL-NEW, SAL-PICK, SAL-REVIEW): the order's customer, date, the next challan
 * number (issued at post), vehicle and driver; per size the pipes on this vehicle (filled with what is left, up to the
 * lock) and their weight, typed (PROP-037: no worked-out kg is shown); the total loaded weight is their sum; two camera
 * photos of the loaded truck. SAL-010 (FR-DSP-021): the More trucks coming tick, off by default, and per size what Post
 * releases (or keeps) and what stays short; shown only when the server releases on post (L-45). Save draft keeps it on Ready; Post asks first when pipes come from another order's lock and names that order.
 * No money. post_dispatch checks it all again and is safe to send twice.
 */
export default function DispatchNewRoute() {
  const formKey = useFreshFormKey();
  return <RequireAccess op="dispatch.create"><DispatchNewScreen key={formKey} /></RequireAccess>;
}

type Photo = { path: string; uri: string | null };

function DispatchNewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useText();
  const params = useLocalSearchParams<{ orderId?: string }>();
  const orderId = params.orderId ?? '';
  const options = useDispatchOptions(orderId);
  const save = useSaveDispatch();
  const post = usePostDispatch();
  const back = () => router.navigate({ pathname: '/dispatch', params: { tab: 'ready' } });
  useBackTo(back);

  const [loaded, setLoaded] = useState(false);
  const [id, setId] = useState(() => uuid());
  const [date, setDate] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [driver, setDriver] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [kgs, setKgs] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Record<PhotoSide, Photo | null>>({ front: null, back: null });
  const [shooting, setShooting] = useState<PhotoSide | null>(null);
  const [dateOpen, setDateOpen] = useState(false);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [moreTrucks, setMoreTrucks] = useState(false);

  const data = options.data ?? null;
  useEffect(() => {
    if (loaded || !data) return;
    const draft = data.draft;
    if (draft) {
      setId(draft.id);
      setDate(draft.dispatchDate ?? data.today);
      setVehicle(draft.vehicleNo ?? '');
      setDriver(draft.driver ?? '');
      setDriverPhone(draft.driverPhone ?? '');
      const saved = new Map(draft.lines.map((line) => [line.lineId, line]));
      setPicks(Object.fromEntries(data.lines.map((line) => [line.lineId, String(saved.get(line.lineId)?.pipes ?? 0)])));
      setKgs(Object.fromEntries(draft.lines.map((line) => [line.lineId, line.weightKg === null ? '' : String(Number(line.weightKg))])));
      setPhotos({ front: draft.frontPhoto ? { path: draft.frontPhoto, uri: null } : null, back: draft.backPhoto ? { path: draft.backPhoto, uri: null } : null });
    } else {
      setDate(data.today);
      setPicks(Object.fromEntries(data.lines.map((line) => [line.lineId, String(defaultPipes(line))])));
    }
    setLoaded(true);
  }, [data, loaded]);

  const storedPaths = [photos.front, photos.back].filter((photo): photo is Photo => photo !== null && photo.uri === null).map((photo) => photo.path);
  const signed = usePhotoUrls(storedPaths);
  const lines = useMemo(() => data?.lines ?? [], [data]);
  const open = lines.filter((line) => leftToSend(line) > 0);
  const picked = useMemo(() => lines.map((line) => {
    const value = (picks[line.lineId] ?? '0').trim();
    return { line, pipes: /^\d{1,5}$/.test(value) ? Number(value) : 0, weightKg: kgs[line.lineId] ?? '' };
  }), [lines, picks, kgs]);
  const totalPipes = picked.reduce((n, item) => n + item.pipes, 0);
  const loadedKg = loadedGrams(picked);
  const lineProblems = Object.fromEntries(lines.map((line) => [line.lineId, pipesError(picks[line.lineId] ?? '0', line, t)]));
  const missing = postMissing({ date, vehicle, driver, front: photos.front !== null, back: photos.back !== null, lines: picked });
  const borrow = takeFrom(picked);
  const releaseOnPost = data?.releaseOnPost ?? false;
  const phoneOn = data?.driverPhoneOn ?? false;
  const phoneProblem = phoneOn ? phoneError(driverPhone, t) : null;
  const plan = releasePlan(picked, moreTrucks);
  const notLoaded = releasePlan(picked, false).released;

  const input = (): DispatchInput => ({
    id, orderId, date: date || null, vehicle, driver, driverPhone: phoneOn ? driverPhone : null, frontPhoto: photos.front?.path ?? null, backPhoto: photos.back?.path ?? null,
    lines: picked.map(({ line, pipes, weightKg }) => ({ lineId: line.lineId, pipes, weightKg })),
  });
  const fail = (failure: unknown) => setError(errorText(failure) || SAVE_CONNECTION_ERROR);

  const shoot = async (side: PhotoSide) => {
    setError(null);
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) { setError(t('dispatch.photo.noCamera')); return; }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.5, base64: true, exif: false });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset?.base64) return;
    setShooting(side);
    try {
      const path = await dispatchRepository.uploadPhoto(id, side, uuid(), asset.base64);
      setPhotos((now) => ({ ...now, [side]: { path, uri: asset.uri } }));
    } catch (failure) {
      fail(failure);
    } finally {
      setShooting(null);
    }
  };

  const onSave = () => {
    setError(null);
    if (phoneProblem) { setTried(true); setError(t('dispatch.fixFirst')); return; }
    save.mutate(input(), {
      onSuccess: (result) => router.navigate({ pathname: '/dispatch', params: { tab: 'ready', notice: t('dispatch.done.saved', { code: result.code }) } }),
      onError: fail,
    });
  };
  const doPost = (confirmed: string[]) => {
    setError(null);
    post.mutate({ dispatch: input(), takeFrom: confirmed, moreTrucks: releaseOnPost ? moreTrucks : null }, {
      onSuccess: (result) => {
        setConfirming(false);
        const challan = result.challanCode ?? '';
        router.replace({ pathname: '/dispatch-detail', params: { id: result.id,
          notice: releaseOnPost ? postedNotice(result.code, challan, plan, moreTrucks, t) : t('dispatch.done.posted', { code: result.code, challan }) } });
      },
      onError: (failure) => {
        setConfirming(false);
        if (isLocksMoved(failure)) { void options.refetch(); setError(t('dispatch.locksMoved')); } else fail(failure);
      },
    });
  };
  const onPost = () => {
    setTried(true);
    if (missing.length > 0 || phoneProblem || Object.values(lineProblems).some(Boolean)) { setError(t('dispatch.fixFirst')); return; }
    if (borrow.length > 0) { setError(null); setConfirming(true); return; }
    doPost([]);
  };

  const header = (
    <Appbar.Header style={f.appbar} statusBarHeight={insets.top}>
      <Appbar.BackAction onPress={back} />
      <Appbar.Content title={data?.draft ? data.draft.code : t('dispatch.new.title')} titleStyle={f.title} />
    </Appbar.Header>
  );
  if (!data || !loaded) {
    return (
      <View style={f.screen}>
        {header}
        <View style={s.content}>
          <Text style={s.info}>{options.isError ? t('dispatch.loadFailed') : options.isLoading ? t('dispatch.loading') : t('dispatch.orderGone')}</Text>
          {options.isError ? <Button mode="outlined" style={s.start} onPress={() => { void options.refetch(); }}>{t('common.retry')}</Button> : null}
        </View>
      </View>
    );
  }
  const busy = save.isPending || post.isPending || shooting !== null;
  const need = (field: (typeof missing)[number]) => tried && missing.includes(field);

  return (
    <KeyboardAvoidingView style={f.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {header}
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <View style={s.card}>
          <Text style={s.title}>{data.orderCode} · {data.customerName}</Text>
          <Text style={s.sub}>{[data.customerCity, data.customerAddress, data.customerPhone].filter(Boolean).join(' · ')}</Text>
          <Text style={s.sub}>{t('dispatch.new.challan', { code: data.nextChallan })}</Text>
        </View>

        <Text style={s.section}>{t('dispatch.new.truck')}</Text>
        <SelectBox label={t('dispatch.label.date')} value={date ? formatLongDate(date, language) : ''} empty={!date} icon="calendar"
          error={need('date') ? t('dispatch.need.date') : null} onPress={() => setDateOpen(true)} />
        <View style={s.pair}>
          <View style={s.half}>
            <TextInput mode="outlined" label={t('dispatch.label.vehicle')} value={vehicle} onChangeText={setVehicle} maxLength={20} autoCapitalize="characters"
              error={need('vehicle')} />
            <HelperText type="error" visible={need('vehicle')}>{t('dispatch.need.vehicle')}</HelperText>
          </View>
          <View style={s.half}>
            <TextInput mode="outlined" label={t('dispatch.label.driver')} value={driver} onChangeText={setDriver} maxLength={40} error={need('driver')} />
            <HelperText type="error" visible={need('driver')}>{t('dispatch.need.driver')}</HelperText>
          </View>
        </View>
        {phoneOn ? (
          <View>
            <TextInput mode="outlined" label={t('dispatch.label.driverPhone')} value={driverPhone} onChangeText={setDriverPhone} maxLength={20}
              keyboardType="phone-pad" error={Boolean(phoneProblem) && (tried || driverPhone.trim() !== '')} />
            <HelperText type="error" visible={Boolean(phoneProblem) && (tried || driverPhone.trim() !== '')}>{phoneProblem ?? ''}</HelperText>
          </View>
        ) : null}

        <Text style={s.section}>{t('dispatch.new.pipes')}</Text>
        {open.length === 0 ? <Text style={s.info}>{t('dispatch.new.nothingLeft')}</Text> : null}
        {open.map((line) => (
          <PickCard key={line.lineId} line={line} value={picks[line.lineId] ?? '0'} problem={lineProblems[line.lineId] ?? null} tried={tried}
            onChange={(next) => setPicks((now) => ({ ...now, [line.lineId]: next.replace(/[^0-9]/g, '') }))}
            kg={kgs[line.lineId] ?? ''} onKg={(next) => setKgs((now) => ({ ...now, [line.lineId]: next.replace(/[^0-9.]/g, '') }))} />
        ))}
        {need('pipes') ? <Text style={s.redSmall}>{t('dispatch.need.pipes')}</Text> : null}
        {open.length > 0 ? (
          <View style={[s.card, s.sumRow]}>
            <Text style={s.sub}>{t('dispatch.label.actual')} · {pipesText(totalPipes, t)}</Text>
            <Text style={s.sumValue}>{kgText(loadedKg)}</Text>
          </View>
        ) : null}
        {need('weight') ? <Text style={s.redSmall}>{t('dispatch.need.weight')}</Text> : null}
        {releaseOnPost && open.length > 0 ? (
          <AfterTruck plan={plan} moreTrucks={moreTrucks} notLoaded={notLoaded} onToggle={() => setMoreTrucks((now) => !now)} disabled={busy} />
        ) : null}

        <Text style={s.section}>{t('dispatch.new.photos')}</Text>
        <View style={s.pair}>
          {(['front', 'back'] as const).map((side) => {
            const photo = photos[side];
            const uri = photo?.uri ?? (photo ? signed.data?.[photo.path] ?? null : null);
            return (
              <Pressable key={side} onPress={() => { void shoot(side); }} disabled={busy} accessibilityRole="button"
                accessibilityLabel={t(`dispatch.photo.${side}`)}
                style={({ pressed }) => [s.photo, need(side) ? s.photoMissing : null, pressed ? s.pressed : null]}>
                {uri ? <Image source={{ uri }} style={s.photoImage} /> : (
                  <MaterialCommunityIcons name={side === 'front' ? 'truck-outline' : 'truck-cargo-container'} size={36} color={c.primary} />
                )}
                <Text style={s.photoLabel}>{shooting === side ? t('dispatch.photo.saving') : t(`dispatch.photo.${side}`)}</Text>
                <Text style={s.sub}>{photo ? t('dispatch.photo.retake') : t('dispatch.photo.take')}</Text>
              </Pressable>
            );
          })}
        </View>
        {need('front') || need('back') ? <Text style={s.redSmall}>{t('dispatch.need.photos')}</Text> : null}

        {error ? <HelperText type="error" visible>{error}</HelperText> : null}
        <View style={s.buttons}>
          <Button mode="outlined" style={s.button} contentStyle={s.buttonContent} onPress={onSave} loading={save.isPending} disabled={busy}>
            {t('dispatch.action.save')}
          </Button>
          <Button mode="contained" style={s.button} contentStyle={s.buttonContent} onPress={onPost} loading={post.isPending} disabled={busy}>
            {t('dispatch.action.post')}
          </Button>
        </View>
        <Text style={s.info}>{t('dispatch.new.note')}</Text>
      </ScrollView>

      <DatePickerModal locale={language} mode="single" visible={dateOpen} date={date ? fromIsoDate(date) : undefined}
        validRange={{ endDate: fromIsoDate(data.today) }} onDismiss={() => setDateOpen(false)}
        onConfirm={({ date: next }) => { setDateOpen(false); if (next) setDate(toIsoDate(next)); }} />
      <Portal>
        <Dialog visible={confirming} onDismiss={() => setConfirming(false)}>
          <Dialog.Title>{t('dispatch.borrow.title')}</Dialog.Title>
          <Dialog.Content style={s.dialogContent}>
            {borrow.map((donor) => (
              <Text key={donor.orderId} style={s.borrowLine}>{t('dispatch.borrow.line', { pipes: groupInt(donor.pipes), code: donor.orderCode })}</Text>
            ))}
            <Text style={s.sub}>{t('dispatch.borrow.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirming(false)}>{t('common.cancel')}</Button>
            <Button mode="contained" onPress={() => doPost(borrow.map((donor) => donor.orderId))} loading={post.isPending} disabled={post.isPending}>
              {t('dispatch.borrow.action')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </KeyboardAvoidingView>
  );
}

/**
 * After this truck (FR-DSP-021, 022): the tick, then per size ordered · ready · loaded · released (or kept) · short
 * cancelled (owner 13 Dec) · short, and what happens to the order. The short note only counts sizes whose short stays.
 */
function AfterTruck({ plan, moreTrucks, notLoaded, onToggle, disabled }: {
  plan: ReleasePlan; moreTrucks: boolean; notLoaded: number; onToggle: () => void; disabled: boolean;
}) {
  const { t } = useText();
  return (
    <View style={s.card}>
      <Pressable onPress={onToggle} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked: moreTrucks }} style={s.tickRow}>
        <Checkbox.Android status={moreTrucks ? 'checked' : 'unchecked'} onPress={onToggle} disabled={disabled} />
        <Text style={s.title}>{t('dispatch.more.label')}</Text>
      </Pressable>
      <Text style={moreTrucks ? s.sub : s.amberText}>
        {moreTrucks ? t('dispatch.more.on') : t('dispatch.more.off', { n: groupInt(notLoaded) })}
      </Text>
      {plan.rows.map((row) => (
        <View key={row.line.lineId} style={s.sizeRow}>
          <Text style={s.sizeName}>{sizeTitle(row.line)}</Text>
          <Text style={s.sub}>
            {[t('dispatch.size.ordered', { n: groupInt(row.ordered) }),
              // SAL-009 (FR-DSP-017): only "sent before" is added to SAL-010's size line, when something was sent.
              row.line.sentPipes > 0 ? t('dispatch.size.sentBefore', { n: groupInt(row.line.sentPipes) }) : null,
              t('dispatch.size.ready', { n: groupInt(row.ready) }),
              t('dispatch.size.loaded', { n: groupInt(row.loaded) }),
              moreTrucks ? t('dispatch.size.kept', { n: groupInt(row.kept) }) : t('dispatch.size.released', { n: groupInt(row.released) }),
              row.shortCancelled > 0 ? t('dispatch.size.shortCancelled', { n: groupInt(row.shortCancelled) }) : null,
              t('dispatch.size.short', { n: groupInt(row.short) })].filter(Boolean).join(' · ')}
          </Text>
        </View>
      ))}
      {plan.shortCancelled > 0 ? <Text style={s.amberText}>{t('dispatch.more.shortCancelled', { n: groupInt(plan.shortCancelled) })}</Text> : null}
      {plan.short > 0 ? <Text style={s.sub}>{t('dispatch.more.shortNote', { n: groupInt(plan.short) })}</Text> : null}
      {plan.closes ? <Text style={s.sub}>{t('dispatch.more.closes')}</Text> : null}
    </View>
  );
}

/** One size: ordered, sent, locked, in stock; pipes on this vehicle and their weight, typed; pipes from another order. */
function PickCard({ line, value, problem, tried, onChange, kg, onKg }: {
  line: OptionLine; value: string; problem: string | null; tried: boolean; onChange: (value: string) => void; kg: string;
  onKg: (value: string) => void;
}) {
  const { t } = useText();
  const pipes = /^\d{1,5}$/.test(value.trim()) ? Number(value) : 0;
  const plan = problem ? [] : borrowPlan(line, pipes);
  const show = Boolean(problem) && (tried || value.trim() !== '');
  const kgProblem = pipes > 0 ? lineKgError(kg, t) : null;
  const showKg = Boolean(kgProblem) && (tried || kg.trim() !== '');
  return (
    <View style={s.card}>
      <Text style={s.title}>{sizeTitle(line)}</Text>
      <Text style={s.sub}>{t('dispatch.pick.counts', { ordered: groupInt(line.qtyPipes), sent: groupInt(line.sentPipes), locked: groupInt(line.lockedPipes),
        stock: groupInt(line.inStock) })} · {t('dispatch.pick.left', { n: groupInt(leftToSend(line)) })}</Text>
      <View style={s.pickRow}>
        <TextInput mode="outlined" dense label={t('dispatch.pick.labelMax', { n: groupInt(maxPipes(line)) })} value={value} onChangeText={onChange} keyboardType="number-pad" maxLength={5}
          style={s.pickInput} error={show} />
        <TextInput mode="outlined" dense label={t('dispatch.pick.kg')} value={kg} onChangeText={onKg} keyboardType="decimal-pad" maxLength={17}
          style={s.pickInput} error={showKg} right={<TextInput.Affix text="kg" />} />
      </View>
      <HelperText type="error" visible={show || showKg}>{(show ? problem : kgProblem) ?? ''}</HelperText>
      {plan.map((donor) => (
        <Text key={donor.orderId} style={s.amberText}>{t('dispatch.pick.fromOther', { pipes: groupInt(donor.pipes), code: donor.orderCode })}</Text>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 40 },
  info: { color: c.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  start: { alignSelf: 'flex-start', borderRadius: 13 },
  card: { backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, gap: 4, padding: 12 },
  title: { color: c.fg, fontSize: 15, fontWeight: '600' },
  sub: { color: c.muted, fontSize: 13 },
  section: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, paddingHorizontal: 4, textTransform: 'uppercase' },
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  redSmall: { color: c.err, fontSize: 13, fontWeight: '600', paddingHorizontal: 4 },
  pickRow: { alignItems: 'center', flexDirection: 'row', gap: 12, marginTop: 4 },
  pickInput: { flex: 1 },
  sumRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  sumValue: { color: c.fg, fontSize: 15, fontVariant: ['tabular-nums'], fontWeight: '700' },
  amberText: { color: c.warnFg, fontSize: 13, fontWeight: '600' },
  tickRow: { alignItems: 'center', flexDirection: 'row', gap: 4, marginLeft: -8 },
  sizeRow: { borderTopColor: c.line, borderTopWidth: 1, gap: 2, paddingTop: 6 },
  sizeName: { color: c.fg, fontSize: 14, fontWeight: '600' },
  photo: { alignItems: 'center', backgroundColor: c.surface, borderColor: c.line, borderRadius: 12, borderWidth: 1, flex: 1, gap: 4,
    justifyContent: 'center', minHeight: 150, overflow: 'hidden', padding: 10 },
  photoMissing: { borderColor: c.err, borderWidth: 2 },
  photoImage: { borderRadius: 8, height: 90, width: '100%' },
  photoLabel: { color: c.fg, fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.7 },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { borderRadius: 13, flex: 1 },
  buttonContent: { minHeight: 52 },
  dialogContent: { gap: 6 },
  borrowLine: { color: c.fg, fontSize: 16, fontWeight: '700' },
});
