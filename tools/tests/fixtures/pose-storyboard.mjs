import {actor} from './actor-sight.mjs';
const R=Math.PI/180;
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n);
const unit=a=>mul(a,1/Math.hypot(...a)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
  dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),qz=a=>[0,0,Math.sin(a*R/2),Math.cos(a*R/2)];
export function openingCurtain({fps='24/1',yaw=0,origin=[0,0,0],first=0,pitch=0}={}){
  const [num,den]=fps.split('/').map(Number),end=first+16,T=n=>n+first;
  const rot=(p,a)=>[p[0]*Math.cos(a*R)-p[1]*Math.sin(a*R),p[0]*Math.sin(a*R)+p[1]*Math.cos(a*R),p[2]],
    world=(p,a=yaw,o=origin)=>add(o,rot(p,a)),neutral=[0,0,0],other=[origin[0]-3.4,origin[1]+5.1,origin[2]+.16];
  const rig=actor('Curator storyboard character',[0,0],0,fps);
  rig.clock={fps,frames:16,firstFrame:first};
  for(const t of Object.values(rig.takes)){
    t.rig.neck={parent:'root',offset:[0,0,.53]};
    t.rig.shoulder={parent:'root',offset:[.14,0,.24]};
    t.rig.elbow={parent:'shoulder',offset:[.34,0,0]};
    t.rig.hand={parent:'elbow',offset:[.28,0,0]};
    t.frames=[0,15].map((n,i)=>({atS:n*den/num,root:[0,0,1],rotations:{neck:qz(i?7:-3)}}));
  }
  const proxy=(a,b)=>({roles:{focus:{joint:'aim',min:[-.1,-.1,-.1],max:[.1,.1,.1]}},
    view:{pos:world([.2,-2.8,1.9],a,b),target:world([.2,0,1.24],a,b),fov:48}});
  const sockets=(deg,o)=>({heel:{keys:[[T(0),world([0,0,0],deg,o)],[T(15),world([0,0,0],deg,o)]]}});
  rig.source={sockets:sockets(0,neutral),proxy:proxy(0,neutral)};
  rig.cues=[{id:'ready',joint:'aim',fromFrame:T(0),byFrame:T(2),holdFrames:2,positionM:.06}];
  function room(deg,o,cueX=0){
    return {marks:Object.fromEntries(Object.entries(rig.marks).map(([v,d])=>[v,world(d.point,deg,o)])),sockets:sockets(deg,o),proxy:proxy(deg,o),
      cueMarks:{ready:world([cueX,0,1.4],deg,o)}};
  }
  rig.venues={hall:room(yaw,origin),other:room(yaw-53,other,.035)};
  const [w,h]=[150,96];
  const views={
    front:{pos:world([-.7,-2.65,1.72]),target:world([0,.15,1.22]),fov:42},
    side:{pos:world([2.35,.9,1.70]),target:world([.14,.18,1.22]),fov:44},
    witness:{pos:world([-1.85,1.64,1.82]),target:world([.12,.15,1.20]),fov:47}
  };
  function position(v,p){
    const d=sub(p,v.pos),J=unit(sub(v.target,v.pos)),right=unit(cross(J,[0,0,1])),up=cross(right,J),F=h*.5/Math.tan(v.fov*R/2);
    return [w*.5+F*dot(d,right)/dot(d,J),h*.5-F*dot(d,up)/dot(d,J)];
  }
  const curve=[[5,52,-63,12],[8,69,-71,8],[11,82,-60,5]],rotY=(p,deg)=>[Math.cos(deg*R)*p[0]+Math.sin(deg*R)*p[2],p[1],-Math.sin(deg*R)*p[0]+Math.cos(deg*R)*p[2]];
  const draw=([f,A,B,C])=>{
    const a=add(rot([.34,0,0],0),rot([.28,0,0],B)),tip=add(a,rot([.15,0,0],B+C)),
      place=p=>world(add([.14,0,1.24],rot(rotY(p,pitch),A))),truePoints={wrist:place(a),finger:place(tip)};
    const marks={frame:T(f),points:Object.fromEntries(Object.entries(truePoints).map(([k,p])=>[k,Object.fromEntries(Object.entries(views).map(([n,v])=>[n,position(v,p)]))]))};
    return {marks,truePoints};
  };
  const expected=curve.map(draw),pass={id:'open',marks:expected.map(v=>v.marks)},bad=structuredClone(pass);bad.id='misread';
  bad.marks[1].points.finger.witness[0]+=9;
  const a=(axis,minDeg,maxDeg,preferDeg=0)=>({axis,minDeg,maxDeg,preferDeg});
  const brief={name:'Virtual curator open-hand beat',venue:'hall',range:[first,end],edit:[T(3),T(13)],
    views,heldOut:'witness',frameSize:[w,h],
    markers:{wrist:{joint:'hand',radiusM:.055,colour:'#f4b530'},finger:{joint:'hand',offset:[.15,0,0],radiusM:.049,colour:'#4ee0a4'}},
    controls:{shoulder:[a([0,0,1],-105,110,30),a([0,1,0],-60,60)],elbow:[a([0,0,1],-108,105,-35)],hand:[a([0,0,1],-98,105)]},
    protect:[{joint:'heel',angleDeg:.5,positionM:.002},{joint:'neck',angleDeg:.5,positionM:.002}],
    proxy:{parts:{torso:{a:'root',b:'neck',radiusM:.14,colour:'#6494e7'},upper:{a:'shoulder',b:'elbow',radiusM:.027,colour:'#421a8a'},
      forearm:{a:'elbow',b:'hand',radiusM:.024,colour:'#8cc8ef'}},boxes:{}},
    boards:[bad,pass],limits:{minVisiblePixels:3,minVisibleFraction:.40,pinM:.004,localRateDegS:1150}};
  return {rig,brief,expected};
}
