// Bounded compact same-colour component centroids shared by supplied-plate tools.
export function markerComponents(pixels,markers,frame,w,h,detector){
  const lists=markers.map(()=>[]),J=new Int8Array(w*h).fill(-1),{tolerance8,minPixels,maxPixels,maxDiameter,minFill}=detector;
  // Every pixel of a plate against every marker: plain numbers side by side, for this is where the time goes.
  const count=markers.length,want=new Float64Array(count*3);
  markers.forEach((z,j)=>want.set(z.rgb,j*3));
  for(let i=0,L=0;i<J.length;i++,L+=3){
    const r=pixels[L],g=pixels[L+1],b=pixels[L+2];
    for(let j=0,k=0;j<count;j++,k+=3){
      if(Math.abs(r-want[k])>tolerance8||Math.abs(g-want[k+1])>tolerance8||Math.abs(b-want[k+2])>tolerance8)continue;
      J[i]=j;
      if(lists[j].length<=maxPixels)lists[j].push(i);
      break;
    }
  }
  const points={},diagnostic={};
  for(const [j,list] of lists.entries()){
    const k=markers[j].id,n=list.length;
    const fail=reason=>{points[k]=null;diagnostic[k]={reason,count:n>maxPixels?null:n};};
    if(n<minPixels||n>maxPixels){fail('wrong-pixel-count');continue;}
    const queue=[list[0]];J[list[0]]=-2;
    let x0=w,x1=-1,y0=h,y1=-1,sx=0,sy=0;
    for(let i=0;i<queue.length;i++){
      const v=queue[i],x=v%w,y=Math.floor(v/w);
      sx+=x+.5;sy+=y+.5;
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
      const add=v=>{if(J[v]===j){J[v]=-2;queue.push(v);}};
      if(x>0)add(v-1);if(x+1<w)add(v+1);if(y>0)add(v-w);if(y+1<h)add(v+w);
    }
    if(queue.length!==n){fail('multiple-or-fragmented-markers');continue;}
    const dx=x1-x0+1,dy=y1-y0+1;
    if(x0<1||y0<1||x1+1>=w||y1+1>=h||Math.max(dx,dy)>maxDiameter||n<dx*dy*minFill){
      fail('clipped-or-noncompact-marker');continue;
    }
    points[k]=[sx/n,sy/n];diagnostic[k]={count:n,bbox:[x0,y0,x1+1,y1+1]};
  }
  return {frame,points,diagnostic};
}
