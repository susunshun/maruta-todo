// ICNS contains standard PNG representations for Finder / Dock at 1x and 2x.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'maruta-icon-'));
try{
 const chunks=[];
 for(const [type,size] of [['icp4',16],['icp5',32],['icp6',64],['ic07',128],['ic08',256],['ic09',512],['ic10',1024],['ic11',32],['ic12',64],['ic13',256],['ic14',512]]){
  const file=path.join(temp,`${type}.png`);
  execFileSync('/usr/bin/sips',['-z',String(size),String(size),'assets/maruta-icon.png','--out',file],{stdio:'ignore'});
  const png=fs.readFileSync(file),header=Buffer.alloc(8);header.write(type);header.writeUInt32BE(png.length+8,4);chunks.push(header,png);
 }
 const body=Buffer.concat(chunks),header=Buffer.alloc(8);header.write('icns');header.writeUInt32BE(body.length+8,4);fs.writeFileSync('assets/Maruta.icns',Buffer.concat([header,body]));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
