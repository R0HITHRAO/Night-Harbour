/* The coastal region is deterministic and can be regenerated without assets. */
(() => {
  'use strict';
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  const hash=(x,z)=>{let n=Math.imul(x+129,374761393)^Math.imul(z+71,668265263);
    n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;};
  function noise(x,z){
    const X=Math.floor(x),Z=Math.floor(z),a=smooth(0,1,x-X),b=smooth(0,1,z-Z);
    return (hash(X,Z)*(1-a)+hash(X+1,Z)*a)*(1-b)+(hash(X,Z+1)*(1-a)+hash(X+1,Z+1)*a)*b;
  }
  const districts=[
    {name:'Freight Harbour',x:0,z:-44,kind:'harbour',rx:24,rz:62},
    {name:'Mariner Town',x:0,z:70,kind:'town',rx:47,rz:35},
    {name:'West Shipworks',x:-115,z:-34,kind:'industry',rx:32,rz:34},
    {name:'East Quay',x:115,z:-70,kind:'quay',rx:32,rz:34},
    {name:'Highland Station',x:0,z:205,kind:'station',rx:32,rz:25},
    {name:'Outer Light',x:0,z:-187,kind:'light',rx:12,rz:12}
  ];
  const roads=[
    [0,16,0,242],[-115,40,115,40],[-65,92,65,92],[-55,150,55,150],
    [-115,-30,-23,-30],[23,-78,115,-78],[-115,-78,-65,-78],
    [-115,-65,-115,40],[115,-100,115,40],
    [12,-103,12,-174],[12,-174,0,-187]
  ];
  function roadDistance(x,z,road){
    const [a,b,c,d]=road,dx=c-a,dz=d-b;
    const t=clamp(((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz),0,1);
    return Math.hypot(x-a-t*dx,z-b-t*dz);
  }
  const roadDist=(x,z)=>Math.min(...roads.map(r=>roadDistance(x,z,r)));
  const islands=[[0,150,250,150],[-120,-42,68,117],[120,-56,68,110],[0,-187,31,29]];
  function rawHeight(x,z){
    let mass=-5;
    for(const [cx,cz,rx,rz] of islands){
      const d=1-((x-cx)/rx)**2-((z-cz)/rz)**2;
      const upland=smooth(110,210,z);
      const hills=noise(x*.019,z*.019)*(5+upland*13)+noise(x*.043+18,z*.043)*1.7;
      mass=Math.max(mass,-5+smooth(0,.24,d)*(5.2+hills));
    }
    for(const a of districts.slice(1)){
      const dist=Math.max(Math.abs(x-a.x)/a.rx,Math.abs(z-a.z)/a.rz);
      const blend=1-smooth(.82,1.18,dist);
      if(blend>0)mass=mass*(1-blend)+.18*blend;
    }
    return mass;
  }
  // The terrain mesh uses a 4 m grid. Collision samples the same triangles.
  const minX=-280,minZ=-232,maxX=280,maxZ=312,grid=4;
  const nx=(maxX-minX)/grid+1,nz=(maxZ-minZ)/grid+1;
  const heights=new Float32Array(nx*nz);
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++)heights[j*nx+i]=rawHeight(minX+i*grid,minZ+j*grid);
  function terrain(x,z){
    const X=clamp((x-minX)/grid,0,nx-1.00001),Z=clamp((z-minZ)/grid,0,nz-1.00001);
    const i=Math.floor(X),j=Math.floor(Z),u=X-i,v=Z-j;
    const a=heights[j*nx+i],b=heights[(j+1)*nx+i],c=heights[(j+1)*nx+i+1],d=heights[j*nx+i+1];
    return v>=u?a+(b-a)*v+(c-b)*u:a+(d-a)*u+(c-d)*v;
  }
  function dock(x,z){return Math.abs(x)<=23.5&&z>=-107.4&&z<=16;}
  function walkHeight(x,z){
    if(dock(x,z))return 0;
    const h=terrain(x,z);
    return roadDist(x,z)<3.8?Math.max(.04,h+.06):h;
  }
  function walkable(x,z,r=.28){
    if(x<minX+4||x>maxX-4||z<minZ+4||z>maxZ-4)return false;
    if(dock(x,z))return true;
    return terrain(x,z)>-.7||roadDist(x,z)<3.8-r;
  }
  function generate(g){
    const {face,terrainFace,box,tube,beam,solid,colors,rgb}=g;
    const sand=rgb('#827d68'),grass=rgb('#455b4c'),rock=rgb('#52616a');
    const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
    for(let j=0;j<nz-1;j++)for(let i=0;i<nx-1;i++){
      const x=minX+i*grid,z=minZ+j*grid;
      const a=heights[j*nx+i],b=heights[(j+1)*nx+i],c=heights[(j+1)*nx+i+1],d=heights[j*nx+i+1];
      if(Math.max(a,b,c,d)<-1.3)continue;
      const h=(a+b+c+d)/4,variation=noise(x*.06,z*.06);
      const col=mix(mix(sand,grass,smooth(-.2,1.6,h)),rock,smooth(4,7,h)*.6+variation*.12);
      terrainFace([[x,a,z],[x,b,z+grid],[x+grid,c,z+grid],[x+grid,d,z]],col);
    }
    // Roads continue across the water on raised causeways.
    for(const [x1,z1,x2,z2] of roads){
      const len=Math.hypot(x2-x1,z2-z1),dx=(x2-x1)/len,dz=(z2-z1)/len;
      const sx=-dz,sz=dx,steps=Math.ceil(len/3);
      const pt=(t,s)=>{
        const x=x1+(x2-x1)*t+sx*s,z=z1+(z2-z1)*t+sz*s;
        return [x,Math.max(.04,terrain(x,z)+.09),z];
      };
      for(let n=0;n<steps;n++){
        const a=n/steps,b=(n+1)/steps;
        face([pt(a,-3.8),pt(a,3.8),pt(b,3.8),pt(b,-3.8)],rgb('#35444a'),1);
        if(n%2===0){
          const p=pt((a+b)/2,0);
          box(p[0],p[1]+.012,p[2],Math.abs(dx)*1.15+Math.abs(sx)*.09,.018,
            Math.abs(dz)*1.15+Math.abs(sz)*.09,colors.amber,2);
        }
        const mid=pt((a+b)/2,0);
        if(terrain(mid[0],mid[2])<-1.2){
          const A=pt(a,-3.7),B=pt(b,-3.7),C=pt(a,3.7),D=pt(b,3.7);
          for(const [p,q] of [[A,B],[C,D]]){
            beam([p[0],p[1]+.85,p[2]],[q[0],q[1]+.85,q[2]],.08,colors.edge,2);
            beam(p,[p[0],p[1]+.9,p[2]],.09,colors.steel,2);
            face([p,q,[q[0],q[1]-.65,q[2]],[p[0],p[1]-.65,p[2]]],colors.dark,2);
          }
        }
      }
    }
    function building(x,z,w,d,h,col){
      const y=terrain(x,z);
      solid(x,z,w+.5,d+.5);
      box(x,y+.10,z,w+.55,.3,d+.55,colors.dark,2);
      box(x,y+h/2+.2,z,w,h,d,col,2);
      box(x,y+h+.22,z,w+.4,.22,d+.4,colors.edge,2);
      box(x,y+h+.36,z,w-.22,.08,d-.22,colors.dark,2);
      box(x+w*.19,y+h+.61,z,1.15,.45,.9,colors.steel,2);
      for(const side of [-1,1]){
        for(let yy=1.5;yy<h-.3;yy+=1.7){
          for(let xx=-w/2+.85;xx<w/2-.4;xx+=1.35){
            const lit=hash(Math.round(x*9+xx*5),Math.round(z*7+yy*9))>.38;
            const X=x+xx,Y=y+yy,Z=z+side*(d/2+.045);
            face([[X-.28,Y-.25,Z],[X+.28,Y-.25,Z],[X+.28,Y+.25,Z],[X-.28,Y+.25,Z]],
              lit?colors.amber:colors.navy,lit?4:2);
          }
          for(let zz=-d/2+.9;zz<d/2-.4;zz+=1.5){
            const X=x+side*(w/2+.045),Y=y+yy,Z=z+zz;
            face([[X,Y-.24,Z-.28],[X,Y+.24,Z-.28],[X,Y+.24,Z+.28],[X,Y-.24,Z+.28]],colors.blue,4);
          }
        }
      }
      box(x,y+.95,z+d/2+.08,.85,1.7,.10,colors.dark,2);
      box(x,y+1.95,z+d/2+.22,1.2,.10,.45,colors.edge,2);
    }
    const palettes=[rgb('#556570'),rgb('#70655a'),rgb('#405760'),rgb('#68716a')];
    const landmarks=[[-139,-57],[138,-90],[-22,177],[23,177]];
    for(const district of districts.slice(1,5)){
      const spacing=district.kind==='industry'?11:9;
      for(let x=-district.rx*.72;x<=district.rx*.72;x+=spacing)
        for(let z=-district.rz*.72;z<=district.rz*.72;z+=spacing){
          const X=district.x+x,Z=district.z+z;
          const seed=hash(Math.round(X),Math.round(Z));
          if(roadDist(X,Z)<8.5||terrain(X,Z)<0||seed<.13||
            landmarks.some(([a,b])=>Math.hypot(X-a,Z-b)<10))continue;
          const w=4.5+seed*2,d=4.4+hash(Math.round(Z),Math.round(X))*2;
          const h=district.kind==='industry'?4+seed*2:3.2+Math.floor(seed*3)*1.7;
          building(X,Z,w,d,h,palettes[Math.floor(seed*4)%4]);
        }
    }
    // Coastal woodland, with sparse low-poly crowns beyond the town streets.
    function crown(x,y,z,r,h,col){
      for(let i=0;i<7;i++){
        const a=i*Math.PI*2/7,b=(i+1)*Math.PI*2/7;
        face([[x+Math.cos(a)*r,y,z+Math.sin(a)*r],[x+Math.cos(b)*r,y,z+Math.sin(b)*r],
          [x,y+h,z],[x,y+h,z]],col,0);
      }
    }
    for(let x=-250;x<=250;x+=8)for(let z=-170;z<=280;z+=8){
      const X=x+(hash(x,z)-.5)*5,Z=z+(hash(z,x)-.5)*5,Y=terrain(X,Z);
      if(Y<1.1||roadDist(X,Z)<7||hash(x+8,z)<.49)continue;
      if(districts.some(d=>Math.abs(X-d.x)<d.rx*1.08&&Math.abs(Z-d.z)<d.rz*1.08))continue;
      const h=2.4+hash(x,z+4)*2.2;
      solid(X,Z,.35,.35);
      tube(X,Y+.65,Z,.15,.09,1.4,rgb('#51483b'),2,6);
      crown(X,Y+1,Z,1.15,h,rgb('#29493f'));
      crown(X,Y+1.9,Z,.85,h*.8,rgb('#355449'));
    }
    // Outer Light lighthouse on its rocky island.
    const lx=0,lz=-187,ly=terrain(lx,lz);
    solid(lx,lz,4,4);
    tube(lx,ly+.25,lz,2.4,2.4,.5,colors.dark,2,16);
    for(let i=0;i<6;i++)tube(lx,ly+.5+i*1.5+.75,lz,1.55-i*.11,1.44-i*.11,1.5,
      i%2?rgb('#9a6149'):rgb('#a3aaa3'),2,16);
    tube(lx,ly+9.8,lz,1.2,1.2,.25,colors.edge,2,16);
    tube(lx,ly+10.5,lz,.82,.82,1.2,colors.amber,4,12);
    tube(lx,ly+11.3,lz,1.2,.15,.6,colors.dark,2,16);
    // Distinct silhouettes at the shipworks, quay and highland ridge.
    for(const [x,z] of landmarks.slice(0,2)){
      const y=terrain(x,z);
      solid(x,z,3.5,3.5);
      box(x,y+.25,z,4,.5,4,colors.dark,2);
      for(const a of [-1,1])for(const b of [-1,1])
        beam([x+a*1.4,y+.5,z+b*1.4],[x+a*.7,y+8,z+b*.7],.24,colors.steel,2);
      for(let h=1;h<7;h+=2){
        beam([x-1,y+h,z+1],[x+1,y+h+2,z+1],.12,colors.edge,2);
        beam([x+1,y+h,z+1],[x-1,y+h+2,z+1],.12,colors.edge,2);
      }
      box(x,y+8,z,2.4,.45,2.4,colors.steel,2);
      box(x,y+8.7,z,1.7,1.1,1.7,colors.dark,2);
      box(x,y+8.8,z+.87,1.2,.45,.04,colors.amber,4);
      beam([x,y+9,z],[x+7,y+12,z],.24,colors.steel,2);
      beam([x,y+11,z],[x+7,y+12,z],.14,colors.edge,2);
      beam([x+7,y+12,z],[x+7,y+5,z],.045,colors.dark,2);
    }
    for(const [x,z] of landmarks.slice(2)){
      const y=terrain(x,z);solid(x,z,2.4,2.4);
      tube(x,y+.2,z,1.3,1.3,.4,colors.dark,2,12);
      tube(x,y+6,z,.55,.26,12,rgb('#879592'),2,12);
      box(x,y+12,z,.8,.8,1.8,colors.edge,2);
      for(let i=0;i<3;i++){
        const a=i*Math.PI*2/3+.25;
        beam([x,y+12,z+.95],[x+Math.sin(a)*4.5,y+12+Math.cos(a)*4.5,z+.95],.27,colors.edge,2);
      }
    }
  }
  let mapBase=null;
  function drawMap(ctx,player){
    const X=220,Y=105,W=525,H=510;
    const sx=x=>X+(x-minX)/(maxX-minX)*W,sz=z=>Y+(z-minZ)/(maxZ-minZ)*H;
    if(!mapBase){
    const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
    mapBase=canvas;
    const output=ctx;ctx=canvas.getContext('2d');
    ctx.fillStyle='#10232f';ctx.fillRect(X,Y,W,H);
    for(let j=0;j<nz-1;j++)for(let i=0;i<nx-1;i++){
      const h=heights[j*nx+i];if(h<-.9)continue;
      ctx.fillStyle=h>4?'#536657':'#354e49';
      ctx.fillRect(sx(minX+i*grid),sz(minZ+j*grid),W/(nx-1)+1,H/(nz-1)+1);
    }
    ctx.lineWidth=3;ctx.strokeStyle='#84938a';
    for(const [a,b,c,d] of roads){ctx.beginPath();ctx.moveTo(sx(a),sz(b));ctx.lineTo(sx(c),sz(d));ctx.stroke();}
    ctx.fillStyle='#44717c';ctx.fillRect(sx(-24),sz(-108),sx(24)-sx(-24),sz(16)-sz(-108));
    ctx.font='700 12px Consolas, monospace';ctx.textAlign='center';
    for(const d of districts){
      ctx.fillStyle='#efc881';ctx.beginPath();ctx.arc(sx(d.x),sz(d.z),4,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#e0ece8';ctx.fillText(d.name.toUpperCase(),sx(d.x),sz(d.z)-9);
    }
    ctx.textAlign='left';ctx.strokeStyle='#537384';ctx.strokeRect(X,Y,W,H);
    ctx=output;
    }
    ctx.drawImage(mapBase,0,0);
    ctx.fillStyle='#83ffe0';ctx.beginPath();ctx.arc(sx(player.x),sz(player.z),6,0,Math.PI*2);ctx.fill();
  }
  window.HarbourWorld={generate,terrain,walkHeight,walkable,drawMap,districts,roads};
})();
