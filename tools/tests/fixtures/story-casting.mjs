// The same gallery story cue, independent left and right hall scenery, no game input.
const rad=Math.PI/180;
const around=d=>[0,0,Math.sin(d*rad/2),Math.cos(d*rad/2)];
const xyz=(x,y,z)=>[x,y,z];
export function galleryStory(){
  const rig={root:{parent:null},shoulder:{parent:'root',offset:[0,0,0]},elbow:{parent:'shoulder',offset:[.4,0,0]},
    hand:{parent:'elbow',offset:[.35,0,0]},heel:{parent:'root',offset:[0,-.1,-.8]},
    signalPivot:{parent:'root',offset:[0,0,.24]},signal:{parent:'signalPivot',offset:[.36,0,0]}};
  const W=xyz(.75*Math.cos(Math.PI/6),.05*Math.sin(Math.PI/6),1.3),F=xyz(0,-.1,.5),S=xyz(0,.36,1.54);
  const targetRig=structuredClone(rig);targetRig.elbow.offset=[.44,0,0];targetRig.hand.offset=[.36,0,0];
  for(const name of ['shoulder','elbow','hand'])targetRig[name].axes=[{axis:[0,0,1],minDeg:-105,maxDeg:105}];
  const roles={
    torso:{joint:'root',min:[-.13,-.11,-.26],max:[.13,.11,.26],colour:'#354884'},
    palm:{joint:'hand',min:[-.07,-.04,-.04],max:[.07,.04,.04],colour:'#60ad48'},
    signal:{joint:'signal',min:[-.075,-.04,-.10],max:[.075,.04,.10],colour:'#ffbf52'}
  };
  const proxy=(pos,target)=>({roles:structuredClone(roles),view:{pos,target,fov:46},width:144,height:90});
  const frame=(f,signal)=>({atS:f/24,root:[0,0,1.3],rotations:{shoulder:around(30),elbow:around(-60),hand:around(30),signalPivot:around(signal)}});
  const take=f=>({rig:structuredClone(rig),frames:[frame(0,0),frame(f,90),frame(12,90)]});
  const marks={apron:{point:[0,0,0]},wing:{point:[3,0,0]},back:{point:[0,2,0]},witness:{point:[3,2,0],check:true}};
  const venue=(deg,origin,delta,markShift)=>{
    const C=Math.cos(deg*rad),U=Math.sin(deg*rad),P=([x,y,z])=>[origin[0]+x*C-y*U,origin[1]+x*U+y*C,origin[2]+z];
    const handle=dx=>P([W[0]+dx,W[1],W[2]]);
    return {marks:Object.fromEntries(Object.entries(marks).map(([k,x])=>[k,P(x.point)])),
      rig:structuredClone(targetRig),sockets:{handle:{keys:[[0,handle(.02)],[6,handle(delta)],[12,handle(.02)]],toward:[C,U,0]},
        heel:{keys:[[0,P(F)],[12,P(F)]]}},
      cueMarks:{reveal:P([S[0]+markShift,S[1],S[2]]),linger:P([S[0]+markShift,S[1],S[2]])},
      proxy:proxy(P([1,-3.7,2.1]),P([0,0,1.25]))};
  };
  return {name:'Gallery reveal',clock:{fps:'24/1',frames:13},marks,
    source:{sockets:{handle:{keys:[[0,W],[12,W]],toward:[1,0,0]},heel:{keys:[[0,F],[12,F]]}},proxy:proxy([1,-3.7,2.1],[0,0,1.25])},
    takes:{early:take(4),late:take(8)},
    contacts:[{id:'palm_seat',joint:'hand',socket:'handle',positionM:.013,localDirection:[1,0,0],angleDeg:2},
      {id:'heel_hold',joint:'heel',socket:'heel',positionM:.006}],
    cues:[
      {id:'reveal',joint:'signal',fromFrame:1,byFrame:6,holdFrames:2,positionM:.045},
      {id:'linger',joint:'signal',fromFrame:3,byFrame:9,holdFrames:2,positionM:.045,after:['reveal']}
    ],venues:{left:venue(90,[3,2,.1],.12,0),right:venue(-55,[-3,2.5,-.05],.10,.015)},
    limits:{maxRepairKeys:2,maxSocketDeltaM:.14}
  };
}
