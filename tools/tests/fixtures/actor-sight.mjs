const rad=Math.PI/180;
export function actor(name,origin,deg,fps='24/1',stride=0){
  const [num,den]=fps.split('/').map(Number),rig={root:{parent:null},heel:{parent:'root',offset:[0,0,-1]},aim:{parent:'root',offset:[0,0,.4]}};
  const quaternion=[0,0,Math.sin(deg*rad/2),Math.cos(deg*rad/2)];
  const take=()=>({rig,frames:[0,11].map(f=>({atS:f*den/num,root:[f*stride,0,1],rotations:{root:quaternion}}))});
  const markers={one:{point:[0,0,0]},two:{point:[2,0,0]},three:{point:[0,2,0]},held:{point:[2,2,0],check:true}};
  const proxy=(x,y)=>({roles:{focus:{joint:'aim',min:[-.1,-.1,-.1],max:[.1,.1,.1]}},view:{pos:[x+.5,y-3,1.8],target:[x,y,1],fov:48}});
  const foot=(x,y)=>({heel:{keys:[[0,[x,y,0]],[11,[x+11*stride,y,0]]]}});
  const venue=(x,y,d)=>({marks:Object.fromEntries(Object.entries(markers).map(([k,v])=>[k,[x+v.point[0],y+v.point[1],0]])),
    sockets:foot(x,y),proxy:proxy(x,y),cueMarks:{ready:[x+d,y,1.4]}});
  return {name,clock:{fps,frames:12},marks:markers,source:{sockets:foot(0,0),proxy:proxy(0,0)},
    takes:{first:take(),reference:take()},contacts:[{id:'anchor',joint:'heel',socket:'heel'}],
    cues:[{id:'ready',joint:'aim',fromFrame:0,byFrame:2,holdFrames:stride?1:2,positionM:.06}],
    venues:{hall:venue(origin[0],origin[1],0),other:venue(origin[0]-4,origin[1]+4,.035)}};
}

export function world(){
  const guide=actor('Lookout brief',[-2,0],0),guest=actor('Arrival brief',[2,0],180);
  const scene={name:'Backstage screen reveal',clock:{fps:'24/1',frames:12},
    actors:{guide:{venue:'hall',sourceSpan:[0,12],starts:[0],root:'root',aim:'aim',forward:[1,0,0]},
      guest:{venue:'hall',sourceSpan:[0,12],starts:[0],root:'root',aim:'aim',forward:[1,0,0]}},
    beats:[{id:'introduce',actor:'guide',partner:'guest',fromFrame:0,byFrame:2,holdFrames:1,distanceM:[3,5],actorFacingDeg:4,partnerFacingDeg:4}]};
  const geometry={observer:'guide',partner:'guest',
    eyes:{main:{joint:'aim',forward:[1,0,0]}},targets:{face:{joint:'aim'}},blockers:{screen:{
      min:[-.13,-.28,-.85],max:[.13,.28,.85],yawDeg:0,
      track:[[0,[0,1.3,1.4]],[3,[0,1.3,1.4]],[4,[0,0,1.4]],[7,[0,0,1.4]],[8,[0,1.3,1.4]],[11,[0,1.3,1.4]]]
    }},
    phases:[{id:'before',state:'clear',fromFrame:0,endFrame:4,linear:true},{id:'during',state:'blocked',fromFrame:4,endFrame:8,linear:true},
      {id:'after',state:'clear',fromFrame:8,endFrame:12,linear:true}]};
  return {guide,guest,scene,geometry};
}
