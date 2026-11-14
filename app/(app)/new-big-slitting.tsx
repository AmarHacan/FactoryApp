import { useFocusEffect,useLocalSearchParams,useRouter } from 'expo-router';
import { useCallback,useEffect,useMemo,useState } from 'react';
import { ScrollView,StyleSheet,View } from 'react-native';
import { Button,Card,Chip,HelperText,Menu,Text,TextInput } from 'react-native-paper';
import { useAvailableParentCoils,useParentCoils,useBigSlittingOperations,useCreateBigSlitting } from '@/src/features/slitting/hooks';
import type { ParentCoil,BigSlittingChildType } from '@/src/features/slitting/models';
import { SlittingRepository } from '@/src/features/slitting/repository';
type ChildInput={key:number;childCode:string;childType:BigSlittingChildType;widthMm:string;weightKg:string};
const uuid=()=> 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16);});
const childId=()=>`SLIT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2,6).toUpperCase()}`;
export default function NewBigSlittingScreen(){
 const router=useRouter();const params=useLocalSearchParams<{parentId?:string;parentCoil?:string;reference?:string}>();
 const repo=useMemo(()=>new SlittingRepository(),[]);const available=useAvailableParentCoils(repo);const all=useParentCoils(repo);const operations=useBigSlittingOperations(repo);const mutation=useCreateBigSlitting(repo);
 const [parent,setParent]=useState<ParentCoil|null>(null);const [menu,setMenu]=useState(false);const [search,setSearch]=useState('');
 const [date,setDate]=useState(new Date().toISOString().slice(0,10));const [reference,setReference]=useState('');
 const [children,setChildren]=useState<ChildInput[]>([{key:1,childCode:childId(),childType:'coil',widthMm:'',weightKg:''}]);
 const [remarks,setRemarks]=useState('');const [error,setError]=useState('');const [requestKey]=useState(uuid());
 useFocusEffect(useCallback(()=>{setError('');return undefined;},[]));
 useEffect(()=>{if(params.parentId&&all.data){const found=all.data.find(x=>x.id===params.parentId);if(found){setParent(found);setReference(params.reference??'');}}},[params.parentId,params.reference,all.data]);
 const usedIds=new Set((operations.data??[]).filter(o=>o.status==='completed').map(o=>o.parentCoilId));
 const filtered=(available.data??[]).filter(x=>!usedIds.has(x.id)&&x.coilId.toLowerCase().includes(search.toLowerCase().trim()));
 const totalWeight=children.reduce((sum,x)=>sum+(Number(x.weightKg)||0),0);
 const totalWidth=children.reduce((sum,x)=>sum+(Number(x.widthMm)||0),0);
 const remaining=parent?Math.max(0,Number(parent.originalWeightKg)-Number(parent.originalWeightKg?Number(parent.originalWeightKg)-Number(parent.remainingWeightKg):0)-totalWeight):0;
 const isAdditional=Boolean(params.parentId);
 const update=(id:number,field:'childCode'|'widthMm'|'weightKg',value:string)=>setChildren(xs=>xs.map(x=>x.key===id?{...x,[field]:value}:x));
 async function submit(){
  if(!parent){setError('Select a parent coil.');return;}
  if(children.some(x=>!Number.isFinite(Number(x.widthMm))||Number(x.widthMm)<=0||!Number.isFinite(Number(x.weightKg))||Number(x.weightKg)<=0||(x.childType==='coil'&&!x.childCode.trim()))){setError('Each output or waste entry needs a positive width and measured weight. Usable outputs also need a unique ID.');return;}
  const ids=children.filter(x=>x.childType==='coil').map(x=>x.childCode.trim().toLowerCase());if(new Set(ids).size!==ids.length){setError('Output IDs must be unique.');return;}
  if(totalWidth>Number(parent.widthMm)){setError('Total output and waste width exceeds the original parent width.');return;}
  if(totalWeight>Number(parent.remainingWeightKg)){setError(`Output and waste weight exceeds the remaining parent allocation of ${parent.remainingWeightKg} kg.`);return;}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){setError('Enter operation date as YYYY-MM-DD.');return;}
  try{
   await mutation.mutateAsync({operationDate:date,reference:reference.trim()||null,parentCoilId:parent.id,children:children.map(({childCode,childType,widthMm,weightKg})=>({childCode:childType==='coil'?childCode.trim():'',childType,widthMm,weightKg})),remarks:remarks.trim()||null,idempotencyKey:requestKey});
   router.replace({pathname:'/big-slitting',params:{saved:'1',coilId:parent.coilId,recordCount:String(children.length)}});
  }catch(e){setError(e instanceof Error?e.message:'Unable to post Big Slitting outputs.');}
 }
 return <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
  <View style={s.heading}><Text variant="headlineSmall" style={s.title}>{isAdditional?'Add Slitting Outputs':'New Big Slitting'}</Text><Text style={s.muted}>One operation per parent coil. Add usable outputs and waste records directly to that operation; no batch records are created.</Text></View>
  <Card mode="outlined" style={s.card}><Card.Content style={s.section}><Text variant="titleMedium" style={s.title}>Parent Coil</Text>
   {isAdditional?<><Text variant="titleLarge" style={s.title}>{parent?.coilId??params.parentCoil??'Loading…'}</Text><Text style={s.muted}>Original weight: {parent?.originalWeightKg??'—'} kg · Remaining: {parent?.remainingWeightKg??'—'} kg</Text></>:
   <Menu visible={menu} onDismiss={()=>setMenu(false)} anchor={<Button mode="outlined" onPress={()=>setMenu(true)} icon="chevron-down">{parent?.coilId??'Select available parent coil'}</Button>}>
    <View style={s.search}><TextInput dense mode="outlined" placeholder="Search Coil ID" value={search} onChangeText={setSearch}/></View>
    <ScrollView style={{maxHeight:250}}>{filtered.map(x=><Menu.Item key={x.id} title={`${x.coilId} · ${x.widthMm} mm · ${x.remainingWeightKg} kg`} onPress={()=>{setParent(x);setMenu(false);}}/>)}</ScrollView>
   </Menu>}
   {parent?<View style={s.metrics}><View style={s.metric}><Text style={s.muted}>Thickness</Text><Text>{parent.thicknessMm} mm</Text></View><View style={s.metric}><Text style={s.muted}>Width</Text><Text>{parent.widthMm} mm</Text></View><View style={s.metric}><Text style={s.muted}>Original</Text><Text>{parent.originalWeightKg} kg</Text></View></View>:null}
  </Card.Content></Card>
  {!isAdditional?<Card mode="outlined" style={s.card}><Card.Content style={s.section}><Text variant="titleMedium" style={s.title}>Operation Details</Text><TextInput label="Operation date (YYYY-MM-DD)" mode="outlined" value={date} onChangeText={setDate}/><TextInput label="Reference (optional)" mode="outlined" value={reference} onChangeText={setReference}/></Card.Content></Card>:null}
  <Card mode="outlined" style={s.card}><Card.Content style={s.section}>
   <View style={s.between}><Text variant="titleMedium" style={s.title}>Slitting Outputs & Waste</Text><Chip>{children.length}</Chip></View>
   {children.map((x,i)=><View key={x.key} style={s.output}><View style={s.between}><Text style={s.title}>Record {i+1}</Text><Button compact icon="delete-outline" disabled={children.length===1} onPress={()=>setChildren(xs=>xs.filter(y=>y.key!==x.key))}>Remove</Button></View>
    <View style={s.row}><Button compact mode={x.childType==='coil'?'contained':'outlined'} onPress={()=>setChildren(xs=>xs.map(y=>y.key===x.key?{...y,childType:'coil'}:y))}>Usable output</Button><Button compact mode={x.childType==='waste'?'contained':'outlined'} onPress={()=>setChildren(xs=>xs.map(y=>y.key===x.key?{...y,childType:'waste'}:y))}>Waste</Button></View>
    {x.childType==='coil'?<TextInput dense mode="outlined" label="Output ID" autoCapitalize="characters" value={x.childCode} onChangeText={v=>update(x.key,'childCode',v)}/>:null}
    <View style={s.row}><TextInput dense mode="outlined" label="Width (mm)" keyboardType="decimal-pad" value={x.widthMm} onChangeText={v=>update(x.key,'widthMm',v)} style={s.half}/><TextInput dense mode="outlined" label="Measured weight (kg)" keyboardType="decimal-pad" value={x.weightKg} onChangeText={v=>update(x.key,'weightKg',v)} style={s.half}/></View>
   </View>)}
   <Button mode="outlined" icon="plus" onPress={()=>setChildren(xs=>[...xs,{key:Math.max(0,...xs.map(x=>x.key))+1,childCode:childId(),childType:'coil',widthMm:'',weightKg:''}])}>Add Output / Waste</Button>
  </Card.Content></Card>
  <Card mode="outlined" style={s.card}><Card.Content style={s.section}><Text variant="titleMedium" style={s.title}>Weight Calculation</Text><View style={s.between}><Text style={s.muted}>Original parent weight</Text><Text>{parent?Number(parent.originalWeightKg).toFixed(3):'—'} kg</Text></View><View style={s.between}><Text style={s.muted}>Previously allocated</Text><Text>{parent?(Number(parent.originalWeightKg)-Number(parent.remainingWeightKg)).toFixed(3):'—'} kg</Text></View><View style={s.between}><Text style={s.muted}>This submission (coil + waste)</Text><Text>{totalWeight.toFixed(3)} kg</Text></View><View style={s.between}><Text style={s.title}>Remaining after posting</Text><Text style={s.title}>{remaining.toFixed(3)} kg</Text></View><Text style={s.muted}>Remaining = original parent weight − all usable output weights − all waste weights. Original parent weight and width are immutable.</Text><TextInput label="Remarks (optional)" mode="outlined" multiline value={remarks} onChangeText={setRemarks}/></Card.Content></Card>
  {error?<HelperText type="error" visible>{error}</HelperText>:null}
  <View style={s.actions}><Button mode="outlined" onPress={()=>router.back()} style={{flex:1}}>Cancel</Button><Button mode="contained" icon="content-cut" loading={mutation.isPending} disabled={mutation.isPending||!parent||(!isAdditional&&operations.isLoading)} onPress={()=>void submit()} style={{flex:1}} contentStyle={{minHeight:48}}>Post Records</Button></View>
 </ScrollView>;
}
const s=StyleSheet.create({content:{backgroundColor:'#F4F6F8',flexGrow:1,gap:14,padding:16,paddingBottom:32},heading:{gap:5},title:{color:'#17252D',fontWeight:'700'},muted:{color:'#52616B',lineHeight:20},card:{backgroundColor:'#FFF',borderColor:'#D7E0E4'},section:{gap:12},search:{paddingHorizontal:12,paddingTop:8,width:270},metrics:{flexDirection:'row',gap:8},metric:{backgroundColor:'#F4F6F8',borderRadius:8,flex:1,gap:4,padding:10},between:{alignItems:'center',flexDirection:'row',justifyContent:'space-between',gap:8},row:{flexDirection:'row',gap:8},half:{flex:1,minWidth:0},output:{backgroundColor:'#F8FAFB',borderColor:'#E1E7EA',borderRadius:10,borderWidth:1,gap:8,padding:10},actions:{flexDirection:'row',gap:10}});
