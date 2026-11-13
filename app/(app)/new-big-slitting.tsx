import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, Divider, HelperText, Menu, Text, TextInput } from 'react-native-paper';
import { useAvailableInventoryCoils, useInventoryCoils, useBigSlittingOperations, useCreateBigSlitting } from '@/src/features/slitting/hooks';
import type { InventoryCoil } from '@/src/features/slitting/models';
import { SlittingRepository } from '@/src/features/slitting/repository';

type Output={key:number;coilId:string;widthMm:string;weightKg:string};
const uuid=()=> 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16);});
const childId=()=>`SLIT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2,6).toUpperCase()}`;
export default function NewBigSlittingScreen(){
 const router=useRouter();const params=useLocalSearchParams<{parentId?:string;parentCoil?:string;reference?:string}>();
 const repo=useMemo(()=>new SlittingRepository(),[]);const coils=useAvailableInventoryCoils(repo);const allCoils=useInventoryCoils(repo);const operations=useBigSlittingOperations(repo);const mutation=useCreateBigSlitting(repo);
 const [parent,setParent]=useState<InventoryCoil|null>(null);const [menu,setMenu]=useState(false);const [search,setSearch]=useState('');
 const [date,setDate]=useState(new Date().toISOString().slice(0,10));const [reference,setReference]=useState('');
 const [outputs,setOutputs]=useState<Output[]>([{key:1,coilId:childId(),widthMm:'',weightKg:''}]);
 const [trimWidth,setTrimWidth]=useState('0');const [trimWeight,setTrimWeight]=useState('0');const [remarks,setRemarks]=useState('');
 const [error,setError]=useState('');const [key]=useState(uuid());
 useFocusEffect(useCallback(()=>{setError('');return undefined;},[]));
 useEffect(()=>{if(params.parentId&&coils.data){const found=(allCoils.data??[]).find(x=>x.id===params.parentId);if(found){setParent(found);setReference(params.reference??'');}}},[params.parentId,params.reference,allCoils.data]);
 const usedParentIds=new Set((operations.data??[]).map(x=>x.parentCoilId));const filtered=(coils.data??[]).filter(x=>!usedParentIds.has(x.id)&&x.coilId.toLowerCase().includes(search.toLowerCase().trim()));
 const sumWeight=outputs.reduce((s,x)=>s+(Number(x.weightKg)||0),0),sumWidth=outputs.reduce((s,x)=>s+(Number(x.widthMm)||0),0);
 const trimW=Number(trimWeight)||0,trimWd=Number(trimWidth)||0;
 const remainingPreview=parent?Math.max(0,Number(parent.remainingWeightKg)-sumWeight):0;
 const isAdditional=Boolean(params.parentId);
 const update=(id:number,field:'coilId'|'widthMm'|'weightKg',value:string)=>setOutputs(xs=>xs.map(x=>x.key===id?{...x,[field]:value}:x));
 async function submit(){
  if(!parent){setError('Select a parent coil.');return;}
  if(outputs.some(x=>!x.coilId.trim()||!Number.isFinite(Number(x.widthMm))||Number(x.widthMm)<=0||!Number.isFinite(Number(x.weightKg))||Number(x.weightKg)<=0)){setError('Each child needs an ID, positive width and measured weight.');return;}
  const ids=outputs.map(x=>x.coilId.trim().toLowerCase());if(new Set(ids).size!==ids.length){setError('Child Coil IDs must be unique.');return;}
  if(trimWd<0||trimW<0||((trimWd===0)!==(trimW===0))){setError('Trim width and weight must both be zero or both be positive.');return;}
  if(sumWidth+trimWd>Number(parent.widthMm)){setError('Child widths plus trim width exceed the original parent width for this batch.');return;}
  if(sumWeight>Number(parent.remainingWeightKg)){setError(`Child output weight exceeds the remaining parent allocation of ${parent.remainingWeightKg} kg.`);return;}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){setError('Enter operation date as YYYY-MM-DD.');return;}
  try{
   await mutation.mutateAsync({operationDate:date,reference:reference.trim()||null,parentCoilId:parent.id,outputs:outputs.map(({coilId,widthMm,weightKg})=>({coilId:coilId.trim(),widthMm,weightKg})),trimWidthMm:String(trimWd),trimWeightKg:String(trimW),remarks:remarks.trim()||null,idempotencyKey:key});
   router.replace({pathname:'/big-slitting',params:{saved:'1',coilId:parent.coilId,childCount:String(outputs.length)}});
  }catch(e){setError(e instanceof Error?e.message:'Unable to post slitting batch.');}
 }
 return <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
  <View style={s.heading}><Text variant="headlineSmall" style={s.title}>{isAdditional?'Add Slitting Batch':'New Big Slitting'}</Text><Text style={s.muted}>One operation per parent coil. Add further batches to the same operation as material is processed.</Text></View>
  <Card mode="outlined" style={s.card}><Card.Content style={s.section}>
   <Text variant="titleMedium" style={s.title}>Parent Coil</Text>
   {isAdditional?<><Text variant="titleLarge" style={s.title}>{parent?.coilId??params.parentCoil??'Loading…'}</Text><Text style={s.muted}>Original weight: {parent?.weightKg??'—'} kg · Calculated remaining: {parent?.remainingWeightKg??'—'} kg</Text></>:
   <Menu visible={menu} onDismiss={()=>setMenu(false)} anchor={<Button mode="outlined" onPress={()=>setMenu(true)} icon="chevron-down">{parent?.coilId??'Select available parent coil'}</Button>}>
    <View style={s.search}><TextInput dense mode="outlined" placeholder="Search Coil ID" value={search} onChangeText={setSearch}/></View>
    <ScrollView style={{maxHeight:250}}>{filtered.map(x=><Menu.Item key={x.id} title={`${x.coilId} · ${x.widthMm} mm · ${x.remainingWeightKg} kg`} onPress={()=>{setParent(x);setMenu(false);}}/>)}</ScrollView>
   </Menu>}
   {parent?<View style={s.metrics}><View style={s.metric}><Text style={s.muted}>Thickness</Text><Text>{parent.thicknessMm} mm</Text></View><View style={s.metric}><Text style={s.muted}>Width</Text><Text>{parent.widthMm} mm</Text></View><View style={s.metric}><Text style={s.muted}>Original</Text><Text>{parent.weightKg} kg</Text></View></View>:null}
  </Card.Content></Card>
  {!isAdditional?<Card mode="outlined" style={s.card}><Card.Content style={s.section}><Text variant="titleMedium" style={s.title}>Operation Details</Text><TextInput label="Operation date (YYYY-MM-DD)" mode="outlined" value={date} onChangeText={setDate}/><TextInput label="Reference (optional)" mode="outlined" value={reference} onChangeText={setReference}/></Card.Content></Card>:null}
  <Card mode="outlined" style={s.card}><Card.Content style={s.section}>
   <View style={s.between}><Text variant="titleMedium" style={s.title}>Child Coils</Text><Chip>{outputs.length}</Chip></View>
   {outputs.map((x,i)=><View key={x.key} style={s.output}><View style={s.between}><Text style={s.title}>Child {i+1}</Text><Button compact icon="delete-outline" disabled={outputs.length===1} onPress={()=>setOutputs(xs=>xs.filter(y=>y.key!==x.key))}>Remove</Button></View>
    <TextInput dense mode="outlined" label="Child Coil ID" autoCapitalize="characters" value={x.coilId} onChangeText={v=>update(x.key,'coilId',v)}/>
    <View style={s.row}><TextInput dense mode="outlined" label="Width (mm)" keyboardType="decimal-pad" value={x.widthMm} onChangeText={v=>update(x.key,'widthMm',v)} style={s.half}/><TextInput dense mode="outlined" label="Measured weight (kg)" keyboardType="decimal-pad" value={x.weightKg} onChangeText={v=>update(x.key,'weightKg',v)} style={s.half}/></View>
   </View>)}
   <Button mode="outlined" icon="plus" onPress={()=>setOutputs(xs=>[...xs,{key:Math.max(0,...xs.map(x=>x.key))+1,coilId:childId(),widthMm:'',weightKg:''}])}>Add Child Coil</Button>
  </Card.Content></Card>
  <Card mode="outlined" style={s.card}><Card.Content style={s.section}><Text variant="titleMedium" style={s.title}>Trim & Reconciliation</Text><View style={s.row}><TextInput label="Trim width (mm)" mode="outlined" keyboardType="decimal-pad" value={trimWidth} onChangeText={setTrimWidth} style={s.half}/><TextInput label="Measured trim (kg)" mode="outlined" keyboardType="decimal-pad" value={trimWeight} onChangeText={setTrimWeight} style={s.half}/></View>
   <Divider/><View style={s.between}><Text style={s.muted}>Original parent weight</Text><Text>{parent?Number(parent.weightKg).toFixed(3):'—'} kg</Text></View><View style={s.between}><Text style={s.muted}>Previous child outputs</Text><Text>{parent?(Number(parent.weightKg)-Number(parent.remainingWeightKg)).toFixed(3):'—'} kg</Text></View><View style={s.between}><Text style={s.muted}>This batch child outputs</Text><Text>{sumWeight.toFixed(3)} kg</Text></View><View style={s.between}><Text style={s.muted}>Calculated remaining</Text><Text style={s.title}>{remainingPreview.toFixed(3)} kg</Text></View><View style={s.between}><Text style={s.muted}>Measured trim</Text><Text>{trimW.toFixed(3)} kg</Text></View>
   <TextInput label="Remarks (optional)" mode="outlined" multiline value={remarks} onChangeText={setRemarks}/>
   <Text style={s.muted}>Remaining weight is calculated as original parent weight minus all child coil weights across batches. Original parent weight and width never change.</Text>
  </Card.Content></Card>
  {error?<HelperText type="error" visible>{error}</HelperText>:null}
  <View style={s.actions}><Button mode="outlined" onPress={()=>router.back()} style={{flex:1}}>Cancel</Button><Button mode="contained" icon="content-cut" loading={mutation.isPending} disabled={mutation.isPending||!parent||(!isAdditional&&operations.isLoading)} onPress={()=>void submit()} style={{flex:1}} contentStyle={{minHeight:48}}>{isAdditional?'Post Batch':'Post Operation'}</Button></View>
 </ScrollView>;
}
const s=StyleSheet.create({content:{backgroundColor:'#F4F6F8',flexGrow:1,gap:14,padding:16,paddingBottom:32},heading:{gap:5},title:{color:'#17252D',fontWeight:'700'},muted:{color:'#52616B',lineHeight:20},info:{color:'#155E75',fontWeight:'700'},negative:{color:'#B3261E',fontWeight:'700'},card:{backgroundColor:'#FFF',borderColor:'#D7E0E4'},section:{gap:12},search:{paddingHorizontal:12,paddingTop:8,width:270},metrics:{flexDirection:'row',gap:8},metric:{backgroundColor:'#F4F6F8',borderRadius:8,flex:1,gap:4,padding:10},between:{alignItems:'center',flexDirection:'row',justifyContent:'space-between',gap:8},row:{flexDirection:'row',gap:8},half:{flex:1,minWidth:0},output:{backgroundColor:'#F8FAFB',borderColor:'#E1E7EA',borderRadius:10,borderWidth:1,gap:8,padding:10},actions:{flexDirection:'row',gap:10}});
