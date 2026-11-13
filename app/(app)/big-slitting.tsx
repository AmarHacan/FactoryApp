import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams,useRouter } from 'expo-router';
import { useMemo,useState } from 'react';
import { ScrollView,StyleSheet,View } from 'react-native';
import { ActivityIndicator,Button,Card,Chip,Divider,Portal,Searchbar,SegmentedButtons,Snackbar,Text } from 'react-native-paper';
import { useAvailableInventoryCoils,useBigSlittingOperations } from '@/src/features/slitting/hooks';
import { SlittingRepository } from '@/src/features/slitting/repository';
type Tab='operations'|'coils';type Filter='all'|'active'|'completed';
export default function BigSlittingScreen(){
 const router=useRouter();const params=useLocalSearchParams<{saved?:string;coilId?:string;childCount?:string}>();
 const [tab,setTab]=useState<Tab>('operations');const [filter,setFilter]=useState<Filter>('all');const [search,setSearch]=useState('');
 const repo=useMemo(()=>new SlittingRepository(),[]);const opsQ=useBigSlittingOperations(repo);const coilsQ=useAvailableInventoryCoils(repo);
 const ops=opsQ.data??[],coils=coilsQ.data??[];const q=search.trim().toLowerCase();
 const shownOps=ops.filter(o=>(filter==='all'||o.status=== (filter==='active'?'in_progress':'completed'))&&[o.parentCoilCode,o.reference??'',o.operationDate,...o.outputs.map(x=>x.coilId)].some(x=>x.toLowerCase().includes(q)));
 const childCount=ops.reduce((s,o)=>s+o.outputs.length,0);
 return <ScrollView contentContainerStyle={s.content}>
  <View style={s.heading}><Text variant="headlineSmall" style={s.title}>Big Slitting</Text><Text style={s.muted}>One ongoing operation per parent coil. Record additional splits as separate batches.</Text></View>
  <SegmentedButtons value={tab} onValueChange={v=>setTab(v as Tab)} buttons={[{value:'operations',label:`Operations ${ops.length}`,icon:'content-cut'},{value:'coils',label:`Available Coils ${coils.length}`,icon:'database-outline'}]}/>
  {tab==='operations'?<>
   <View style={s.stats}><Card mode="outlined" style={s.stat}><Card.Content><Text variant="headlineSmall" style={s.title}>{ops.length}</Text><Text style={s.muted}>Operations</Text></Card.Content></Card><Card mode="outlined" style={s.stat}><Card.Content><Text variant="headlineSmall" style={s.title}>{childCount}</Text><Text style={s.muted}>Child Coils</Text></Card.Content></Card><Card mode="outlined" style={s.stat}><Card.Content><Text variant="headlineSmall" style={s.title}>{ops.filter(o=>o.status==='in_progress').length}</Text><Text style={s.muted}>In Progress</Text></Card.Content></Card></View>
   <Searchbar placeholder="Search parent ID, reference or child ID" value={search} onChangeText={setSearch} style={s.search}/>
   <SegmentedButtons value={filter} onValueChange={v=>setFilter(v as Filter)} buttons={[{value:'all',label:'All'},{value:'active',label:'In Progress'},{value:'completed',label:'Completed'}]}/>
   <View style={s.between}><Text variant="titleMedium" style={s.title}>Submitted Operations</Text><Button compact icon="refresh" onPress={()=>void opsQ.refetch()}>Refresh</Button></View>
   {opsQ.isLoading?<ActivityIndicator/>:opsQ.isError?<Card mode="outlined" style={s.card}><Card.Content><Text>Unable to load operations.</Text><Button onPress={()=>void opsQ.refetch()}>Retry</Button></Card.Content></Card>:shownOps.length===0?<Card mode="outlined" style={s.card}><Card.Content style={s.empty}><MaterialCommunityIcons name="clipboard-text-outline" size={34} color="#78909C"/><Text variant="titleMedium" style={s.title}>No matching operations</Text><Text style={s.muted}>Posted operations appear here with their parent, batches and reconciliation.</Text></Card.Content></Card>:shownOps.map(o=><Card key={o.id} mode="outlined" style={s.card} onPress={()=>router.push({pathname:'/big-slitting-operation',params:{id:o.id}})}>
    <Card.Content style={s.cardContent}><View style={s.between}><View style={s.idRow}><MaterialCommunityIcons name="content-cut" size={20} color="#13877F"/><Text variant="titleMedium" style={s.title}>{o.parentCoilCode}</Text></View><Chip compact icon={o.status==='in_progress'?'progress-clock':'check-circle-outline'}>{o.status==='in_progress'?'In Progress':'Completed'}</Chip></View>
     <Text style={s.muted}>{o.reference||'No reference'} · {o.operationDate}</Text>
     <View style={s.grid}><View><Text style={s.label}>Remaining</Text><Text variant="titleMedium" style={s.title}>{Number(o.remainingWeightKg).toFixed(3)} kg</Text></View><View><Text style={s.label}>Consumed</Text><Text variant="titleMedium" style={s.title}>{Number(o.totalConsumedWeightKg).toFixed(3)} kg</Text></View><View><Text style={s.label}>Child Coils</Text><Text variant="titleMedium" style={s.title}>{o.outputs.length}</Text></View><View><Text style={s.label}>Batches</Text><Text variant="titleMedium" style={s.title}>{o.batches.length}</Text></View></View>
     <View style={s.between}><Text style={s.muted}>Cumulative variance</Text><Text style={Number(o.totalVarianceKg)<0?s.negative:s.title}>{Number(o.totalVarianceKg).toFixed(3)} kg</Text></View>
     <Text style={s.childIds} numberOfLines={2}>{o.outputs.map(x=>x.coilId).join(' · ')||'No child coils'}</Text><View style={s.between}><Text style={s.link}>View operation & genealogy</Text><MaterialCommunityIcons name="chevron-right" size={22} color="#155E75"/></View>
    </Card.Content></Card>)}
  </>:<>
   <View style={s.between}><Text variant="titleMedium" style={s.title}>Available Coils</Text><Button compact icon="refresh" onPress={()=>void coilsQ.refetch()}>Refresh</Button></View>
   <Searchbar placeholder="Search Coil ID" value={search} onChangeText={setSearch} style={s.search}/>
   {coilsQ.isLoading?<ActivityIndicator/>:coilsQ.isError?<Text>Unable to load inventory.</Text>:coils.filter(c=>c.coilId.toLowerCase().includes(q)).map(c=>{const operation=ops.find(o=>o.parentCoilId===c.id);return <Card key={c.id} mode="outlined" style={s.card} onPress={operation?()=>router.push({pathname:'/big-slitting-operation',params:{id:operation.id}}):undefined}><Card.Content style={s.cardContent}>
    <View style={s.between}><Text variant="titleMedium" style={s.title}>{c.coilId}</Text><Chip compact>{operation?(operation.status==='in_progress'?'Slitting In Progress':'Operation Completed'):(c.parentCoilId?'Child Coil':'Received Coil')}</Chip></View>
    <Text style={s.muted}>{c.thicknessMm} mm thick · {c.widthMm} mm wide</Text>
    <View style={s.grid}><View><Text style={s.label}>Original weight</Text><Text style={s.title}>{Number(c.weightKg).toFixed(3)} kg</Text></View><View><Text style={s.label}>Available weight</Text><Text style={s.title}>{Number(c.remainingWeightKg).toFixed(3)} kg</Text></View></View>
    {c.parentCoilCode?<Text style={s.muted}>Parent Coil: {c.parentCoilCode}</Text>:null}
    {operation?<Text style={s.link}>Open linked operation details</Text>:null}
   </Card.Content></Card>})}
  </>}
  <Divider/><Button mode="contained" icon="plus" contentStyle={{minHeight:48}} onPress={()=>router.push('/new-big-slitting')}>New Big Slitting</Button>
  <Portal><Snackbar visible={params.saved==='1'} onDismiss={()=>router.setParams({saved:undefined,coilId:undefined,childCount:undefined})} duration={3500}>{`Batch posted for ${params.coilId??'parent coil'} · ${params.childCount??'0'} child coils created.`}</Snackbar></Portal>
 </ScrollView>;
}
const s=StyleSheet.create({content:{backgroundColor:'#F4F6F8',flexGrow:1,gap:14,padding:16,paddingBottom:32},heading:{gap:5},title:{color:'#17252D',fontWeight:'700'},muted:{color:'#52616B',lineHeight:20},label:{color:'#657780',fontSize:12},negative:{color:'#B3261E',fontWeight:'700'},stats:{flexDirection:'row',gap:8},stat:{backgroundColor:'#FFF',borderColor:'#D7E0E4',flex:1},search:{backgroundColor:'#FFF'},between:{alignItems:'center',flexDirection:'row',justifyContent:'space-between',gap:8},idRow:{alignItems:'center',flexDirection:'row',gap:8},card:{backgroundColor:'#FFF',borderColor:'#D7E0E4'},cardContent:{gap:9},grid:{flexDirection:'row',flexWrap:'wrap',gap:12},empty:{alignItems:'center',gap:8,paddingVertical:20},childIds:{color:'#455A64',fontSize:12},link:{color:'#155E75',fontWeight:'700'}});
