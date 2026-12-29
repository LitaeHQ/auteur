#!/usr/bin/env node
// Bake a portable 3D cube from measured corresponding SDR patches.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install as makeGrade } from '../../mcp/lang/modules/colour_grade.mjs';

const format='auteur.grade-lut/1';
const check=(ok,message)=>{if(!ok) throw new Error('export LUT: '+message);};
export function exportGradeLut(input) {
  check(input!==null&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).every(k=>['format','fit','options'].includes(k))
    &&input.format===format,'use the authored LUT export spec');
  const g=makeGrade({GtaError:Error}),{grade}=g.globals,m=grade.fit(input.fit);
  if(m.state!=='matched') return {cube:null,report:{format,state:'blocked',reason:m.reason,match:m,mediaVerified:null}};
  const l=grade.lut(m,input.options);
  const cube=l.state==='ready'?g.cubeText(l):null;
  const delivery={format,...l,calibrationMode:m.calibration.mode};
  if(cube) Object.assign(delivery,{bytes:Buffer.byteLength(cube),sha256:createHash('sha256').update(cube).digest('hex')});
  return {cube,report:delivery};
}
function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/export/export-sdr-lut.mjs --spec grade.json --out look.cube');
  const out=resolve(args[3]),f=statSync(args[1]);
  check(/\.cube$/i.test(out),'output must use .cube extension');
  check(f.isFile()&&f.size>0&&f.size<=256*1024,'spec must be a bounded JSON file');
  const result=exportGradeLut(JSON.parse(readFileSync(args[1],'utf8')));
  if(result.cube) writeFileSync(out,result.cube,{flag:'wx'});
  process.stdout.write(JSON.stringify(result.report,null,2)+'\n');
  if(!result.cube) process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
