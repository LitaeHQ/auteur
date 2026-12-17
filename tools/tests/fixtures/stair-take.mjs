import {actor} from './actor-sight.mjs';
const R=Math.PI/180;
export function grateSteps({fps='24/1',yaw=0,origin=[0,0,0],first=0}={}){
  const [num,den]=fps.split('/').map(Number),end=first+45,f=n=>n+first;
  const stage=(p,deg=yaw,o=origin)=>[o[0]+p[0]*Math.cos(deg*R)-p[1]*Math.sin(deg*R),
    o[1]+p[0]*Math.sin(deg*R)+p[1]*Math.cos(deg*R),o[2]+p[2]];
  const box=(a,b)=>{
    const C=[a[0],b[0]].flatMap(x=>[a[1],b[1]].flatMap(y=>[a[2],b[2]].map(z=>stage([x,y,z]))));
    return {min:a.map((_,i)=>Math.min(...C.map(x=>x[i]))),max:a.map((_,i)=>Math.max(...C.map(x=>x[i])))};
  };
  const neutral=[0,0,0],other=[origin[0]-3.4,origin[1]+5.1,origin[2]+.16],rig=actor('Stair character reference',[0,0],0,fps);
  rig.clock={fps,frames:45,firstFrame:first};
  const quaternion=a=>[0,0,Math.sin(a*R/2),Math.cos(a*R/2)];
  for(const t of Object.values(rig.takes)){
    t.rig.heel.offset=[0,0,-.94];
    t.rig.torso={parent:'root',offset:[0,0,.20]};
    for(const [k,s] of [['L',-1],['R',1]]){
      t.rig['hip'+k]={parent:'root',offset:[0,.14*s,0]};
      t.rig['knee'+k]={parent:'hip'+k,offset:[0,0,-.43]};
      t.rig['ankle'+k]={parent:'knee'+k,offset:[0,0,-.43]};
      t.rig['sole'+k]={parent:'ankle'+k,offset:[0,0,-.08]};
    }
    t.frames=[0,44].map((n,i)=>({atS:n*den/num,root:[0,0,.94],rotations:{torso:quaternion(i?8:0)}}));
  }
  const proxy=(a,b)=>({roles:{focus:{joint:'aim',min:[-.1,-.1,-.1],max:[.1,.1,.1]}},
    view:{pos:stage([.2,-2.8,1.9],a,b),target:stage([.2,0,.94],a,b),fov:48}});
  const sockets=(deg,o)=>({heel:{keys:[[f(0),stage([0,0,0],deg,o)],[f(44),stage([0,0,0],deg,o)]]}});
  rig.source={sockets:sockets(0,neutral),proxy:proxy(0,neutral)};
  rig.cues=[{id:'ready',joint:'aim',fromFrame:f(0),byFrame:f(2),holdFrames:2,positionM:.06}];
  function room(deg,o,cueX=0){
    return {marks:Object.fromEntries(Object.entries(rig.marks).map(([v,d])=>[v,stage(d.point,deg,o)])),sockets:sockets(deg,o),proxy:proxy(deg,o),
      cueMarks:{ready:stage([cueX,0,1.34],deg,o)}};
  }
  rig.venues={hall:room(yaw,origin),other:room(yaw-53,other,.035)};
  const T={
    floor:box([-.55,-.34,-.16],[.09,.34,0]),
    step1:box([.25,-.28,-.04],[.48,-.01,.12]),
    step2:box([.50,.01,-.04],[.755,.28,.20]),
    step3:box([.83,-.28,-.04],[1.08,-.01,.32]),
    bar:box([.15,-.255,-.03],[.22,-.035,.26])
  };
  const mark=(x,y,p)=>({pad:p,xy:stage([x,y,0]).slice(0,2),yawDeg:yaw});
  const swing=(id,liftM,liftFrames=3,dropFrames=3)=>({id,liftM,liftFrames,dropFrames});
  const controls={},a=(minDeg,maxDeg,preferDeg)=>[{axis:[0,1,0],minDeg,maxDeg,preferDeg}];
  for(const k of ['L','R']){
    controls['hip'+k]=a(-142,106,-36);controls['knee'+k]=a(-5,148,72);controls['ankle'+k]=a(-146,108,-36);
  }
  const roles={
    torso:{joint:'torso',min:[-.10,-.13,-.14],max:[.10,.13,.34],colour:'#6494e7'},
    l_upper:{joint:'hipL',min:[-.023,-.026,-.43],max:[.023,.024,0],colour:'#86c8f5'},
    l_lower:{joint:'kneeL',min:[-.019,-.020,-.43],max:[.019,.02,0],colour:'#82a3ec'},
    r_upper:{joint:'hipR',min:[-.023,-.024,-.43],max:[.023,.024,0],colour:'#7a9cd6'},
    r_lower:{joint:'kneeR',min:[-.019,-.02,-.43],max:[.019,.02,0],colour:'#92bdf0'},
    boot_left:{joint:'soleL',min:[-.078,-.055,0],max:[.078,.055,.048],colour:'#ffbd51'},
    boot_right:{joint:'soleR',min:[-.078,-.055,0],max:[.078,.055,.048],colour:'#aff699'}
  };
  const colors=['#746f68','#997656','#856958','#96665f','#ea7149'];
  for(const [i,[k,g]] of Object.entries(T).entries()){
    const offset=g.min.map((x,j)=>(x+g.max[j])/2);
    roles[k]={offset,min:g.min.map((x,j)=>x-offset[j]),max:g.max.map((x,j)=>x-offset[j]),colour:colors[i]};
  }
  const brief={name:'Stair rehearsal past a low rail',venue:'hall',range:[first,end],terrain:T,
    feet:{left:{joint:'soleL',halfM:[.078,.055,.024]},right:{joint:'soleR',halfM:[.078,.055,.024]}},
    initial:{left:mark(-.08,-.14,'floor'),right:mark(-.08,.14,'floor')},controls,
    moves:[
      {id:'over_bar',foot:'left',fromFrame:f(2),landFrame:f(14),to:mark(.36,-.14,'step1'),takes:[swing('low',.05),swing('excessive',.49,4,4),swing('raised',.185)]},
      {id:'right_to_upper',foot:'right',fromFrame:f(16),landFrame:f(28),to:mark(.625,.14,'step2'),takes:[swing('normal',.065)]},
      {id:'left_to_exit',foot:'left',fromFrame:f(30),landFrame:f(42),to:mark(.95,-.14,'step3'),takes:[swing('normal',.06)]}
    ],
    rootTrack:[[0,0,.80],[2,0,.80],[7,.09,.82],[14,.23,.88],[16,.22,.85],[20,.32,.91],[28,.50,.98],[30,.52,.98],[36,.62,1],[42,.80,1.05],[44,.81,1.05]]
      .map(([n,x,z])=>[f(n),stage([x,0,z])]),
    proxy:{roles,view:{pos:stage([1.7,-2.3,1.53]),target:stage([.5,0,.67]),fov:50},width:220,height:124},
    limits:{poseM:.005,angleDeg:1.75,penetrationM:.004,realizedGapM:.001,maxRootShiftM:1.1,jointRateDegS:1750}};
  return {rig,brief};
}
