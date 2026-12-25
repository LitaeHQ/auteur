// An entirely offline solid-box renderer. No game/capture data, camera or file I/O.
import {crc32,deflateSync} from 'node:zlib';
import {axesFromRotation} from './spatial.mjs';

const ex=`return playblast.sheet({
  view:{pos:[0,-8,2],target:[0,0,1.5],fov:48},
  boxes:{
    panel:{min:[-1,-.15,-1],max:[1,.15,1],pos:[0,-2,1.5],colour:"#508af0"},
    parcel:{min:[-.5,-.4,-.5],max:[.5,.4,.5],pos:[0,0,1.5],colour:"#f69b41"},
  }, frames:[{atS:0},{atS:1,poses:{panel:{pos:[3,-2,1.5]}}}],
})`;
export const api=[{
  name:'playblast.sheet',
  sig:'playblast.sheet({boxes={},rig?,rigColours={},view?,frames,width=240,height=135,columns?,background?,focus=[],attach=true})',
  returns:'{state:"proxy_rendered",source:"supplied-proxy",executed:false,visualConfirmed:null,image,viewport,palette,frames,rig?}',
  required:['state','source','image','frames','visualConfirmed'],
  tags:['storyboard','previsualization','contact sheet','proxy render','draft footage','articulated rig','occlusion preview'],
  summary:'Offline. Attach one labelled solid-box PNG sheet for 1–6 viewpoints or beats. Depth-order opaque model proxies per pixel, using authored world boxes and optional exact rig.at poses. Compare visible, behind and tied proxy pixels, not photos or real proof. Supports an optional opticalCenter [u,v] and per-tile camera or box-pose overrides. No capture, game or file calls. See docs/proxy-playblast.md.',
  example:ex,
}];

const eps=1e-8, near=.05, far=500, tileLabel=13, edge=4;
const MAX_IMAGE_BASE64=8*1024*1024, MAX_PICTURES=12;
const defaultRGB=['#56b2f6','#ef9f51','#a4db8b','#de86c8','#f0d26f','#82dada','#ab9df7','#f88183'];
const tieRGB=[245,90,220], radi=Math.PI/180;
const readColour=x=>typeof x==='string'&&/^#[\da-f]{6}$/i.test(x)?
  [1,3,5].map(i=>parseInt(x.slice(i,i+2),16)):
  Array.isArray(x)&&x.length===3&&[...x].every(n=>Number.isInteger(n)&&n>=0&&n<=255)?[...x]:null;
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&num(n,a,b);
const xyz=(x,limit=100000)=>Array.isArray(x)&&x.length===3&&[...x].every(n=>num(n,-limit,limit));
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const name=s=>typeof s==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const axes=['right','forward','up'];
const diff=(a,b)=>a.map((n,i)=>n-b[i]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const round=n=>+n.toFixed(5);
const hex=rgb=>'#'+rgb.map(x=>x.toString(16).padStart(2,'0')).join('');
const scope={state:'proxy_rendered',source:'supplied-proxy',executed:false,visualConfirmed:null,
  limits:'Finite sampled rays through supplied opaque box surfaces and requested camera only. No model mesh, textures, materials, game pixels, world visibility, continuous path, live motion or safety evidence.'};

// 5x7 pixel font limited to the required fixed banner and numeric time.
const glyphs={
  P:[30,17,17,30,16,16,16],R:[30,17,17,30,20,18,17],O:[14,17,17,17,17,17,14],
  X:[17,17,10,4,10,17,17],Y:[17,17,10,4,4,4,4],S:[15,16,16,14,1,1,30],
  '0':[14,17,17,17,17,17,14],'1':[4,12,4,4,4,4,14],'2':[14,17,1,2,4,8,31],
  '3':[30,1,1,14,1,1,30],'4':[2,6,10,18,31,2,2],'5':[31,16,16,30,1,1,30],
  '6':[14,16,16,30,17,17,14],'7':[31,1,2,4,8,8,8],'8':[14,17,17,14,17,17,14],
  '9':[14,17,17,15,1,1,14],'.':[0,0,0,0,0,0,4],' ':[0,0,0,0,0,0,0],
};
function png(w,h,rgb) {
  function chunk(type,bytes) {
    const b=Buffer.alloc(bytes.length+12);
    b.writeUInt32BE(bytes.length);
    b.write(type,4);
    bytes.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);
    return b;
  }
  const header=Buffer.alloc(13), tight=w*3;
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
  const scan=Buffer.alloc((tight+1)*h);
  for(let y=0;y<h;y++) rgb.copy(scan,y*(tight+1)+1,y*tight,(y+1)*tight);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('tEXt',Buffer.from('Comment\x00AUTEUR OFFLINE PROXY ONLY; NOT GAME CAPTURE')),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}

function clipHit(B,sx,sy,out,index) {
  // Parametrise every camera ray with forward component 1. Its parameter
  // is forward depth; projecting to another box's frame keeps it comparable.
  let lo=-Infinity,hi=Infinity,front=0,back=0;
  for(let k=0;k<3;k++) {
    const d=B.forward[k]+sx*B.right[k]+sy*B.up[k];
    if(Math.abs(d)<1e-12) {
      if(B.min[k]>0||B.max[k]<0) return Infinity;
      continue;
    }
    const a=B.min[k]/d,b=B.max[k]/d,reversed=d<0;
    const enter=reversed?b:a,exit=reversed?a:b;
    if(enter>lo){lo=enter;front=k*2+(reversed?1:0);}
    if(exit<hi){hi=exit;back=k*2+(reversed?0:1);}
    if(lo>hi) return Infinity;
  }
  if(lo>=near&&lo<=far){out[index]=front;return lo;}
  // A camera inside a proxy, or clipping through it, sees the actual exit
  // face. Do not invent a painted polygon on the near clipping plane.
  if(lo<near&&hi>=near&&hi<=far){out[index]=back;return hi;}
  return Infinity;
}

function relative(B,camera) {
  const local=(v)=>axes.map(k=>dot(v,B.frame[k]));
  const origin=local(diff(camera.pos,B.frame.pos));
  return {min:diff(B.min,origin),max:diff(B.max,origin),
    right:local(camera.right),forward:local(camera.forward),up:local(camera.up),rgb:B.rgb,
    inside:B.min.every((x,k)=>origin[k]>x&&origin[k]<B.max[k])};
}

// The pixels whose ray can meet a box: the rectangle round its eight projected corners, one pixel wider on every side
// for rounding. A box that reaches to or behind the camera's plane has no such rectangle: all pixels. Nor is there one
// when the camera's axes, seen from the box, are not square to each other: the projection below relies on it.
function pixelBounds(B,width,height,sx,sy) {
  const all=[0,width-1,0,height-1], F=B.forward,R=B.right,U=B.up;
  if(![dot(F,F)-1,dot(R,R)-1,dot(U,U)-1,dot(F,R),dot(F,U),dot(R,U)].every(e=>Math.abs(e)<1e-9)) return all;
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(let c=0;c<8;c++) {
    const p=[c&1?B.max[0]:B.min[0],c&2?B.max[1]:B.min[1],c&4?B.max[2]:B.min[2]], f=dot(p,F);
    if(!(f>1e-3)) return all;
    const u=dot(p,R)/f,v=dot(p,U)/f;
    x0=Math.min(x0,u);x1=Math.max(x1,u);y0=Math.min(y0,v);y1=Math.max(y1,v);
  }
  // sx grows by one step per pixel, sy falls by one.
  const dx=sx[1]-sx[0],dy=sy[0]-sy[1];
  if(!(dx>0&&dy>0)) return all;
  const at=[Math.floor((x0-sx[0])/dx)-1,Math.ceil((x1-sx[0])/dx)+1,Math.floor((sy[0]-y1)/dy)-1,Math.ceil((sy[0]-y0)/dy)+1];
  return at.every(Number.isFinite)?at:all;
}

function paint(B,camera,width,height,focus,out,offsetX,offsetY,stride,bg) {
  const subjects=B.map(x=>relative(x,camera));
  const stats=B.map(()=>[0,0,0,0]), seen=focus.map(()=>[Infinity,Infinity,-1,-1]);
  const focusIndex=new Map(focus.map((n,i)=>[n,i]));
  const d=new Float64Array(B.length), faces=new Uint8Array(B.length);
  const sx=Float64Array.from({length:width},(_,x)=>(2*(x+.5)/width-2*camera.opticalCenter[0])*camera.slope*width/height);
  const sy=Float64Array.from({length:height},(_,y)=>(2*camera.opticalCenter[1]-2*(y+.5)/height)*camera.slope);
  // Fixed face shading for readability: not a real light or colour model.
  const scales=[.88,.82,1,.76,.64,1];
  const bounds=subjects.map(b=>pixelBounds(b,width,height,sx,sy)), row=new Int32Array(B.length);
  let depthTies=0;
  for(let y=0;y<height;y++) {
    let dst=(offsetY+y)*stride+offsetX*3, here=0;
    // Only the boxes this row can meet, in their own order; the others stay at Infinity, as a missed ray leaves them.
    for(let j=0;j<B.length;j++) if(y>=bounds[j][2]&&y<=bounds[j][3]) row[here++]=j;
    d.fill(Infinity);
    for(let x=0;x<width;x++,dst+=3) {
      let best=Infinity,index=-1;
      for(let i=0;i<here;i++) {
        const j=row[i];
        if(x<bounds[j][0]||x>bounds[j][1]){d[j]=Infinity;continue;}
        const t=clipHit(subjects[j],sx[x],sy[y],faces,j);
        d[j]=t;
        if(t===Infinity) continue;
        stats[j][0]++;
        if(t<best){best=t;index=j;}
      }
      if(index<0){out[dst]=bg[0];out[dst+1]=bg[1];out[dst+2]=bg[2];continue;}
      let tied=0;
      for(let i=0;i<here;i++) if(d[row[i]]<=best+eps) tied++;
      if(tied>1) {
        depthTies++;
        for(let i=0;i<here;i++) if(d[row[i]]<=best+eps) stats[row[i]][3]++;
        out[dst]=tieRGB[0];out[dst+1]=tieRGB[1];out[dst+2]=tieRGB[2];
      } else {
        stats[index][1]++;
        const c=subjects[index].rgb,scale=scales[faces[index]];
        out[dst]=Math.round(c[0]*scale);out[dst+1]=Math.round(c[1]*scale);out[dst+2]=Math.round(c[2]*scale);
        const j=focusIndex.get(index);
        if(j!==undefined) {
          const r=seen[j];
          r[0]=Math.min(r[0],x);r[1]=Math.min(r[1],y);r[2]=Math.max(r[2],x);r[3]=Math.max(r[3],y);
        }
      }
    }
  }
  for(const a of stats) a[2]=a[0]-a[1]-a[3]; // mutually exclusive visible, behind, or tied
  return {stats,depthTies,focusRects:seen.map(r=>r[2]<0?null:[r[0]/width,r[1]/height,(r[2]+1)/width,(r[3]+1)/height].map(round)),
    cameraInside:B.flatMap((b,i)=>subjects[i].inside?[b.id]:[])};
}

export function install({globals,s,GtaError}) {
  const require=(ok,why)=>{if(!ok) throw new GtaError('playblast: '+why);};
  const fields=(o,ks,label)=>require(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function makeCamera(v) {
    fields(v,['pos','target','rotDeg','rollDeg','fov','opticalCenter'],'view');
    require(xyz(v.pos)&&num(v.fov,10,130),'view needs bounded XYZ and vertical FOV 10..130°');
    const {pos,fov,opticalCenter=[.5,.5]}=v;
    require(Array.isArray(opticalCenter)&&opticalCenter.length===2&&[...opticalCenter].every(x=>num(x,0,1)),
      'view opticalCenter must be a normalized [u,v] inside the image');
    let rot=v.rotDeg;
    if(v.target!==undefined) {
      const roll=v.rollDeg===undefined?0:v.rollDeg;
      require(rot===undefined&&xyz(v.target)&&num(roll,-180,180),'view uses target plus optional rollDeg, or rotDeg alone');
      const [x,y,z]=diff(v.target,pos), len=Math.hypot(x,y);
      require(len>1e-7,'for vertical or coincident aim supply explicit rotDeg');
      rot=[Math.atan2(z,len)/radi,roll,Math.atan2(-x,y)/radi];
    } else {
      require(v.rollDeg===undefined&&xyz(rot,360),'view without target needs explicit pitch, roll, yaw in rotDeg');
    }
    return {pos,fov,opticalCenter:[...opticalCenter],...axesFromRotation(rot),slope:Math.tan(fov*radi/2)};
  }
  function extent({min,max},label) {
    require(xyz(min,100)&&xyz(max,100)&&min.every((v,i)=>max[i]-v>=.001),
      label+' needs increasing local box endpoints within ±100 m');
    return {min:[...min],max:[...max]};
  }
  function frame(pos,rotDeg,label) {
    require(xyz(pos)&&xyz(rotDeg,360),label+' needs bounded XYZ and optional rotation degrees');
    return {pos:[...pos],...axesFromRotation(rotDeg)};
  }
  function colour(x,label) {
    const c=readColour(x);
    require(c,label+' needs a hex #RRGGBB colour or integer RGB triplet');
    return c;
  }
  function sheet(input) {
    fields(input,['boxes','rig','rigColours','view','frames','width','height','columns','background','focus','attach'],'sheet');
    const {boxes={},rig,rigColours={},view,frames,width=240,height=135,background='#202940',focus=[],attach=true}=input;
    const bg=colour(background,'background');
    require(typeof attach==='boolean'&&int(width,96,320)&&int(height,64,180),
      'viewport is 96..320 × 64..180 pixels; attach is boolean');
    require(Array.isArray(frames)&&int(frames.length,1,6),'choose 1..6 frames');
    const cols=input.columns===undefined?Math.min(frames.length,3):input.columns;
    require(int(cols,1,Math.min(frames.length,3)),'columns must be 1..3 and not more than frame count');
    require(obj(boxes)&&Object.keys(boxes).every(name),'boxes need distinct named roles');
    const boxIds=Object.keys(boxes).sort();
    require(rig===undefined||obj(rig)&&typeof globals.rig?.plan==='function','rig needs an authored rig.plan spec');
    const spec=rig!==undefined?structuredClone(rig):null;
    const plan=spec!==null?globals.rig.plan(spec):null;
    const rigIds=plan?Object.keys(spec.parts).sort():[];
    const ids=[...boxIds,...rigIds];
    require(int(ids.length,1,12)&&new Set(ids).size===ids.length,'use 1..12 total distinct box and rig roles');
    require(obj(rigColours)&&Object.keys(rigColours).every(k=>rigIds.includes(k)),'rigColours must name supplied rig parts');
    require(Array.isArray(focus)&&focus.length<=4&&[...focus].every(k=>ids.includes(k))&&new Set(focus).size===focus.length,
      'choose at most four distinct focus roles');

    const staticBoxes=boxIds.map((id,i)=>{
      const b=boxes[id];
      fields(b,['min','max','pos','rotDeg','colour'],id+' box');
      const rot=b.rotDeg===undefined?[0,0,0]:b.rotDeg;
      return {id,...extent(b,id),rot,frame:frame(b.pos,rot,id),rgb:colour(b.colour===undefined?
        defaultRGB[i%defaultRGB.length]:b.colour,id)};
    });
    const animated=rigIds.map((id,i)=>({id,...extent(spec.parts[id].box,id),
      rgb:colour(Object.hasOwn(rigColours,id)?rigColours[id]:defaultRGB[(i+boxIds.length)%defaultRGB.length],id+' rig')}));
    const checkedView=view===undefined?null:makeCamera(view);
    const rows=Math.ceil(frames.length/cols),W=cols*(width+edge)+edge,H=rows*(height+edge+tileLabel)+edge;
    const out=Buffer.alloc(W*H*3,27);
    const results=[];
    let mostRecent=0;
    [...frames].forEach((row,i)=>{
      fields(row,['atS','view','poses'],'frame');
      const {atS,poses={}}=row;
      require(num(atS,mostRecent,plan?.durationS??600),'frame times must be nondecreasing and inside the rig if supplied');
      mostRecent=atS;
      require(obj(poses)&&Object.keys(poses).every(k=>boxIds.includes(k)),'frame pose overrides apply only to supplied static boxes');
      const frozen=staticBoxes.map(b=>{
        if(!Object.hasOwn(poses,b.id)) return b;
        const p=poses[b.id];
        fields(p,['pos','rotDeg'],b.id+' pose');
        return {...b,frame:frame(p.pos,p.rotDeg===undefined?b.rot:p.rotDeg,b.id)};
      });
      const pose=plan?globals.rig.at(plan,atS):null;
      const B=[...frozen,...animated.map(b=>({...b,frame:pose.parts[b.id]}))];
      const camera=row.view===undefined?checkedView:makeCamera(row.view);
      require(camera,'supply a default view or a view on every frame');
      const x=edge+(i%cols)*(width+edge), y=edge+Math.floor(i/cols)*(height+edge+tileLabel);
      const caption='PROXY '+atS.toFixed(2)+'S';
      for(const [j,ch] of [...caption].entries()) for(const [gy,bits] of glyphs[ch].entries()) {
        for(let gx=0;gx<5;gx++) if(bits&(1<<(4-gx))) {
          const p=((y+2+gy)*W+x+2+j*6+gx)*3;
          out[p]=238;out[p+1]=235;out[p+2]=208;
        }
      }
      const q=paint(B,camera,width,height,focus.map(k=>ids.indexOf(k)),out,x,y+tileLabel,W*3,bg);
      results.push({atS,tile:[x,y+tileLabel],...q,...(pose?{rigConflictCount:pose.conflicts.length}:{})});
    });

    let image=null,issue=null;
    if(attach) {
      require(Array.isArray(s.images),'image attachments unavailable');
      const size=s.images.reduce((n,x)=>n+(x.data?.length??0),0);
      if(s.images.length>=MAX_PICTURES) issue='attachment_count_budget';
      else {
        const data=png(W,H,out).toString('base64');
        if(size+data.length>MAX_IMAGE_BASE64) issue='attachment_bytes_budget';
        else {
          s.images.push({data,mimeType:'image/png',via:'supplied-proxy',
            note:'AUTEUR OFFLINE PROXY ONLY: supplied boxes, not game capture.'});
          image=s.images.length;
        }
      }
    }
    return {...scope,image,issue,viewport:{width,height},sheet:{width:W,height:H,columns:cols},
      clipDepthM:[near,far],palette:[...staticBoxes,...animated].map(({id,rgb})=>[id,hex(rgb)]),
      counts:['projected','visible','behind','depthTied'],focus:[...focus],frames:results,
      ...(plan?{rig:{state:plan.state,firstConflict:plan.firstConflict}}:{})};
  }
  return {globals:{playblast:{sheet}}};
}
