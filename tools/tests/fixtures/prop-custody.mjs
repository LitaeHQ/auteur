const R=Math.PI/180;
const yaw=d=>[0,0,Math.sin(d*R/2),Math.cos(d*R/2)];
export function performer({name,x,y,guest=false,moving=!guest}){
  const rig={root:{parent:null},heel:{parent:'root',offset:[0,0,-1]},aim:{parent:'root',offset:[0,0,.4]},
    arm:{parent:'root',offset:[0,0,.2]},grip:{parent:'arm',offset:[.55,0,0]}};
  const travel=f=>moving?.5*Math.min(1,f/4):0;
  const samples=guest?[[0,0],[9,0],[11,90]]:[[0,0],[4,0],[6,0],[9,-90],[11,-90]];
  const take=()=>({rig,frames:samples.map(([f,g])=>({atS:f/24,root:[0,travel(f),1],rotations:{root:yaw(guest?180:0),arm:yaw(g)}}))});
  const marks={one:{point:[0,0,0]},two:{point:[2,0,0]},three:{point:[0,2,0]},held:{point:[2,2,0],check:true}};
  const proxy=(a,b)=>({roles:{focus:{joint:'aim',min:[-.1,-.1,-.1],max:[.1,.1,.1]}},view:{pos:[a+.5,b-3,1.8],target:[a,b,1],fov:48}});
  const foot=(a,b)=>({heel:{keys:[0,4,11].map(f=>[f,[a,b+travel(f),0]])}});
  const venue=(a,b,d)=>({marks:Object.fromEntries(Object.entries(marks).map(([k,v])=>[k,[a+v.point[0],b+v.point[1],0]])),
    sockets:foot(a,b),proxy:proxy(a,b),cueMarks:{ready:[a+d,b,1.4]}});
  return {name,clock:{fps:'24/1',frames:12},marks,source:{sockets:foot(0,0),proxy:proxy(0,0)},
    takes:{first:take(),reference:take()},contacts:[{id:'plant',joint:'heel',socket:'heel'}],
    cues:[{id:'ready',joint:'aim',fromFrame:0,byFrame:0,holdFrames:1,positionM:.06}],
    venues:{hall:venue(x,y,0),other:venue(x-4,y+4,.035)}};
}
export function exhibit(){
  const giver=performer({name:'Plaque courier',x:-.65,y:0}),receiver=performer({name:'Plaque conservator',x:.65,y:.5,guest:true});
  const scene={name:'Plaque comes to its stand',clock:{fps:'24/1',frames:12},
    actors:{courier:{venue:'hall',sourceSpan:[0,12],starts:[0],root:'root',aim:'aim',forward:[1,0,0],witnessJoints:['grip']},
      conservator:{venue:'hall',sourceSpan:[0,12],starts:[0],root:'root',aim:'aim',forward:[1,0,0],witnessJoints:['grip']}},
    beats:[{id:'offer',actor:'courier',partner:'conservator',fromFrame:4,byFrame:5,holdFrames:1,distanceM:[1.1,1.5],actorFacingDeg:4,partnerFacingDeg:4}]};
  const prop={name:'Museum plaque',
    sockets:{near:{position:[-.10,0,0]},far:{position:[.10,0,0],quatXYZW:yaw(180)},pedestal:{position:[0,0,-.17]}},
    claims:{carrying:{actor:'courier',joint:'grip',socket:'near'},receiving:{actor:'conservator',joint:'grip',socket:'far'},
      stand:{mount:{position:[0,.5,1.03]},socket:'pedestal'}},
    markers:{crown:[0,0,.17],left:[-.17,0,-.16],right:[.17,0,-.16],face:[0,-.055,0]},
    phases:[
      {id:'approach',fromFrame:0,endFrame:4,primary:'carrying',holders:['carrying']},
      {id:'cohold',fromFrame:4,endFrame:6,primary:'carrying',holders:['carrying','receiving']},
      {id:'guest_only',fromFrame:6,endFrame:8,primary:'receiving',holders:['receiving']},
      {id:'dock',fromFrame:8,endFrame:10,primary:'receiving',holders:['receiving','stand']},
      {id:'on_display',fromFrame:10,endFrame:12,primary:'stand',holders:['stand']}
    ],
    withdrawals:[{id:'courier_release',claim:'carrying',fromFrame:9,endFrame:12,minM:.4},
      {id:'conservator_release',claim:'receiving',fromFrame:11,endFrame:12,minM:.4}],
    witnesses:[{id:'crown_track',marker:'crown',keys:[[0,[0,0,1.37]],[4,[0,.5,1.37]],[11,[0,.5,1.37]]],maxM:.005}]
  };
  const proxy={view:{pos:[.8,-1.7,1.75],target:[0,.32,1.2],fov:46},width:200,height:116,
    roles:{plaque:{min:[-.17,-.05,-.17],max:[.17,.05,.17],colour:'#60a6e9'},
      seal:{offset:[.09,-.061,.09],min:[-.025,-.012,-.025],max:[.025,.012,.025],colour:'#f4b859'}}};
  return {giver,receiver,scene,prop,proxy};
}
