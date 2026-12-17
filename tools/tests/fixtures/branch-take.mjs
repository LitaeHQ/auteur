import {actor} from './actor-sight.mjs';
const R=Math.PI/180, qz=a=>[0,0,Math.sin(a*R/2),Math.cos(a*R/2)];
export function rehearsal({fps='24/1',yaw=0,origin=[0,0,0],first=0,pitch=false}={}){
  const qy=a=>[0,Math.sin(a*R/2),0,Math.cos(a*R/2)];
  const [num,den]=fps.split('/').map(Number),end=first+20,f=n=>n+first;
  const phase=(k,m)=>k==='left'?[58,[[0,0],[4,0],[6,1],[9,1],[11,0],[19,0]]]:
    k==='right'?[-54,[[0,0],[7,0],[9,1],[12,1],[14,0],[19,0]]]:[0,[[0,0],[19,0]]];
  const marker=(p,deg,y=0,c=origin)=>{
    const a=deg*R,C=Math.cos(a),S=Math.sin(a);
    return [c[0]+p[0]*C-p[1]*S,c[1]+p[0]*S+p[1]*C,c[2]+p[2]+y];
  };
  const proxy=(deg,o)=>({roles:{
    torso:{joint:'root',min:[-.13,-.09,-.24],max:[.13,.09,.24],colour:'#5880dc'},
    turn:{joint:'wrist',min:[-.052,-.038,-.038],max:[.45,.038,.038],colour:'#ffe58d'},
    cuff:{joint:'cuff',min:[-.05,-.055,-.05],max:[.047,.055,.05],colour:'#e9af35'},
    heel:{joint:'heel',min:[-.085,-.05,0],max:[.085,.15,.045],colour:'#91c4c0'}
  },view:{pos:marker([.7,-2.8,1.8],deg,0,o),target:marker([.14,0,1.13],deg,0,o),fov:48},width:160,height:90});
  function accepted(k){
    const q=actor('Virtual cue '+k,[0,0],0,fps),[turn,curve]=phase(k),neutral=[0,0,0],other=[origin[0]-3.4,origin[1]+5.1,origin[2]+.16];
    q.clock={fps,frames:20,firstFrame:first};
    for(const t of Object.values(q.takes)){
      t.rig.wrist={parent:'root',offset:[0,0,.23]};
      t.rig.cuff={parent:'wrist',offset:[.44,0,0]};
      t.frames=curve.map(([i,w])=>({atS:i*den/num,root:[0,0,1],rotations:{wrist:(pitch?qy:qz)(turn*w)}}));
    }
    const sockets=(deg,o)=>({heel:{keys:[[f(0),marker([0,0,0],deg,0,o)],[end-1,marker([0,0,0],deg,0,o)]]}});
    q.source={sockets:sockets(0,neutral),proxy:proxy(0,neutral)};
    q.cues=[{id:'ready',joint:'aim',fromFrame:f(0),byFrame:f(2),holdFrames:2,positionM:.06}];
    const room=(deg,o,cueX=0)=>({marks:Object.fromEntries(Object.entries(q.marks).map(([v,d])=>[v,marker(d.point,deg,0,o)])),
      sockets:sockets(deg,o),proxy:proxy(deg,o),cueMarks:{ready:marker([cueX,0,1.4],deg,0,o)}});
    q.venues={hall:room(yaw,origin),other:room(yaw-53,other,.035)};
    return q;
  }
  const master=accepted('master'), left=accepted('left'),right=accepted('right');
  const cue=(deg,from,to)=>({joint:'cuff',target:marker([.44*Math.cos(deg*R),pitch?0:.44*Math.sin(deg*R),1.23-(pitch?.44*Math.sin(deg*R):0)],yaw),window:[f(from),f(to)],
    holdFrames:2,positionM:.02,minMasterM:.19});
  const brief={name:'Virtual gallery branching reaction',venue:'hall',clock:{fps},range:[first,end],edit:[f(4),f(16)],
    channels:{wrist:65},protect:[{joint:'heel',positionM:.00005,angleDeg:.01},{joint:'aim',positionM:.00005,angleDeg:.01}],
    watch:['cuff','wrist'],branches:{
      left:{venue:'hall',trials:[{start:f(0),enter:2,leave:2},{start:f(7),enter:2,leave:2},{start:f(4),enter:2,leave:2}],cue:cue(58,8,11)},
      right:{venue:'hall',trials:[{start:f(4),enter:2,leave:2}],cue:cue(-54,9,13)}
    },proxy:proxy(yaw,origin),limits:{maxSpeedMps:10,maxAngularDegS:1120,seamSpeedMps:1.75,seamAngularDegS:160}};
  return {master,left,right,brief};
}
