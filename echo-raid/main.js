import * as THREE from './vendor/three.module.js';
import { Reflector } from './vendor/Reflector.js';
import { makeSurfaceMaps, IslandEffects } from './effects.js';

const $ = id => document.getElementById(id);
const canvas = $('scene'), game = $('game'), overlay = $('overlay');
const touch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
let renderer;
let lighthouseLight;
try {
  renderer = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
} catch {
  $('error').hidden = false;
  $('start').disabled = true;
  throw new Error('WebGL unavailable');
}
const maxRatio=Math.min(devicePixelRatio, touch ? 1 : 1.4);
renderer.setPixelRatio(maxRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = !touch;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x25292e);
// Height-dependent atmospheric scattering is applied in the depth composite.
const camera = new THREE.PerspectiveCamera(62, 1, .12, 260);
const hemi = new THREE.HemisphereLight(0xc8d7e3, 0x514942, 1.65);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0xd2dfff, 2.15);
moon.position.set(-35, 65, -40);
moon.castShadow = !touch;
moon.shadow.mapSize.set(1024, 1024);
Object.assign(moon.shadow.camera, {left:-80,right:80,top:80,bottom:-80,near:1,far:200});
moon.shadow.bias = -.0006;
scene.add(moon);
let seed = 819;
function random() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const smooth = (a,b,x) => { const t=clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };
function hash(x,z) { let n=Math.imul(x+71,374761393)^Math.imul(z+37,668265263); n=Math.imul(n^(n>>>13),1274126177); return ((n^(n>>>16))>>>0)/4294967295; }
function noise(x,z) {
  const i=Math.floor(x), j=Math.floor(z), u=smooth(0,1,x-i), v=smooth(0,1,z-j);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(hash(i,j),hash(i+1,j),u),
    THREE.MathUtils.lerp(hash(i,j+1),hash(i+1,j+1),u),v);
}
const materials = new Map();
const stoneMaps=makeSurfaceMaps('stone'),metalMaps=makeSurfaceMaps('metal');
function mat(color, emissive=0) {
  const key=color+':'+emissive;
  if(!materials.has(key)) {
    const r=(color>>16)&255,g=(color>>8)&255,b=color&255;
    const metal=b>=r&&g>=r&&!emissive;
    materials.set(key,new THREE.MeshStandardMaterial({
      color, ...(!emissive?(metal?metalMaps:stoneMaps):{}),
      normalScale:new THREE.Vector2(.45,.45), metalness:metal ? .42 : .04,
      roughness:1,flatShading:true,emissive:emissive,emissiveIntensity:emissive?2.8:0
    }));
  }
  return materials.get(key);
}
const boxGeo = new THREE.BoxGeometry(1,1,1);
const cylinderGeos = new Map();
const colliders = [], cameraBlockers = [];
function mesh(geometry, material, x, y, z, parent=scene) {
  const m=new THREE.Mesh(geometry,material); m.position.set(x,y,z);
  m.castShadow=true; m.receiveShadow=true; parent.add(m); return m;
}
function box(x,y,z,w,h,d,color,solid=false,emissive=0) {
  const m=mesh(boxGeo,mat(color,emissive),x,y,z);
  m.scale.set(w,h,d);
  if(solid) {
    colliders.push({x,z,hw:w/2,hd:d/2,top:y+h/2});
    cameraBlockers.push(m);
  }
  return m;
}
function cylinder(x,y,z,top,bottom,height,color,sides=8,emissive=0) {
  const key=[top,bottom,height,sides].join(',');
  if(!cylinderGeos.has(key)) cylinderGeos.set(key,new THREE.CylinderGeometry(top,bottom,height,sides));
  return mesh(cylinderGeos.get(key),mat(color,emissive),x,y,z);
}
function terrain(x,z) {
  const angle=Math.atan2(z/76,x/65);
  const r=Math.hypot(x/65,z/76);
  const coast=1+Math.sin(angle*5+.7)*.045+Math.sin(angle*9)*.022;
  const land=1-smooth(coast-.18,coast+.055,r);
  const hills=noise(x*.035,z*.035)*3.4+noise(x*.08+9,z*.08)*.9;
  const ridge=3.1*Math.exp(-((x+5)**2+(z+48)**2)/280);
  return -3.1+land*(4.5+hills+ridge);
}
// Triangulated terrain with per-face colour variation.
const verts=[], cols=[];
const sand=new THREE.Color(0x645d4c), grass=new THREE.Color(0x354638), rock=new THREE.Color(0x414647);
function terrainColor(x,z,y) {
  const c=sand.clone().lerp(grass,smooth(.15,1.9,y)).lerp(rock,smooth(4.2,7,y)*.65);
  return c.multiplyScalar(.83+hash(Math.round(x*4),Math.round(z*4))*.28);
}
function tri(a,b,c) {
  const x=(a[0]+b[0]+c[0])/3,z=(a[2]+b[2]+c[2])/3;
  const col=terrainColor(x,z,(a[1]+b[1]+c[1])/3);
  for(const p of [a,b,c]) { verts.push(...p); cols.push(col.r,col.g,col.b); }
}
const step=2;
for(let x=-78;x<78;x+=step) for(let z=-90;z<90;z+=step) {
  const p=(X,Z)=>[X,terrain(X,Z),Z];
  const a=p(x,z),b=p(x,z+step),c=p(x+step,z+step),d=p(x+step,z);
  if(hash(x,z)>.5) {tri(a,b,c);tri(a,c,d);} else {tri(a,b,d);tri(b,c,d);}
}
const groundGeo=new THREE.BufferGeometry();
groundGeo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
groundGeo.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));
const groundUV=[];
for(let i=0;i<verts.length;i+=3)groundUV.push(verts[i]*.28,verts[i+2]*.28);
groundGeo.setAttribute('uv',new THREE.Float32BufferAttribute(groundUV,2));
groundGeo.computeVertexNormals();
const ground=mesh(groundGeo,new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:1,
  ...stoneMaps,normalScale:new THREE.Vector2(.35,.35)}),0,0,0);
ground.castShadow=false;
// Planar reflection of the island, distorted by two scales of moving ripples.
const water=new Reflector(new THREE.PlaneGeometry(650,650),{
  textureWidth:touch?320:640,textureHeight:touch?180:360,multisample:0,clipBias:.002,
  shader:{
    uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null},uTime:{value:0}},
    vertexShader:`
      uniform mat4 textureMatrix; varying vec4 vRef; varying vec3 p;
      void main(){vRef=textureMatrix*vec4(position,1.);
        vec4 world=modelMatrix*vec4(position,1.);p=world.xyz;
        gl_Position=projectionMatrix*viewMatrix*world;}
    `,
    fragmentShader:`
      uniform sampler2D tDiffuse; uniform float uTime; varying vec4 vRef; varying vec3 p;
      void main(){vec3 v=normalize(cameraPosition-p);
        float a=sin(p.x*1.7+p.z*.8+uTime*.8+sin(p.z*.6));
        float b=sin(p.z*2.6-p.x*.5-uTime*.65);
        float c=sin(p.x*5.1+p.z*3.7+uTime*1.3);
        vec3 n=normalize(vec3(a*.045+c*.012,1.,b*.060+c*.012));
        float fres=pow(1.-max(dot(n,v),0.),3.);
        vec2 uv=vRef.xy/vRef.w+n.xz*.055;
        vec3 reflection=texture2D(tDiffuse,clamp(uv,.001,.999)).rgb;
        float glint=pow(max(dot(reflect(normalize(vec3(.35,-.72,.4)),n),v),0.),85.);
        vec3 col=mix(vec3(.012,.070,.088),reflection,.32+fres*.60)+vec3(.35,.62,.72)*glint;
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }
});
water.rotation.x=-Math.PI/2;water.position.y=-.55;scene.add(water);
const waterUniforms=water.material.uniforms;
const reflect=water.onBeforeRender;let reflectionFrame=0;
water.onBeforeRender=function(...args){
  if(reflectionFrame++%(touch?10:6)===0)reflect.apply(this,args);
};
// A sky dome with a fixed moon and sparse stars.
const sky=mesh(new THREE.SphereGeometry(210,24,14),new THREE.ShaderMaterial({
  side:THREE.BackSide, depthWrite:false,
  uniforms:{daylight:{value:0},sunDirection:{value:new THREE.Vector3(1,0,0)}},
  vertexShader:`varying vec3 p; void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec3 p;uniform float daylight;uniform vec3 sunDirection;
    void main(){vec3 d=normalize(p);
    vec3 col=mix(vec3(.035,.072,.105),vec3(.006,.014,.035),smoothstep(0.,.8,d.y));
    float m=dot(d,normalize(vec3(-.48,.47,-.74)));
    col+=(vec3(.35,.52,.66)*smoothstep(.9978,.9982,m)+vec3(.08,.13,.17)*pow(max(m,0.),55.))*(1.-daylight);
    vec3 day=mix(vec3(.37,.51,.58),vec3(.12,.29,.45),smoothstep(0.,.9,d.y));
    float sun=dot(d,sunDirection);
    day+=vec3(1.,.78,.48)*(smoothstep(.998,.999,sun)*1.5+pow(max(sun,0.),45.)*.22);
    col=mix(col,day,daylight);
    gl_FragColor=vec4(col,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`
}),0,0,0);
sky.castShadow=false; sky.receiveShadow=false;
const nightSky=new THREE.Color(0xc8d7e3),daySky=new THREE.Color(0xd6ecff);
const nightGround=new THREE.Color(0x514942),dayGround=new THREE.Color(0x8a9b9d);
const nightKey=new THREE.Color(0xd2dfff),dayKey=new THREE.Color(0xffe3bd);
const sunDirection=new THREE.Vector3(),moonPosition=moon.position.clone();
let daylight=0,lastShadowUpdate=-10;
function updateWeather(time){
  const phase=time*Math.PI*2/960-Math.PI/2;
  sunDirection.set(Math.cos(phase),Math.sin(phase),-.35).normalize();
  daylight=smooth(-.12,.25,sunDirection.y);
  sky.material.uniforms.daylight.value=daylight;
  sky.material.uniforms.sunDirection.value.copy(sunDirection);
  hemi.color.copy(nightSky).lerp(daySky,daylight);
  hemi.groundColor.copy(nightGround).lerp(dayGround,daylight);
  hemi.intensity=1.65+daylight*.6;
  moon.color.copy(nightKey).lerp(dayKey,daylight);
  moon.intensity=2.15+daylight*.55;
  moon.position.copy(moonPosition).lerp(sunDirection.clone().multiplyScalar(85),daylight);
  if(!touch&&time-lastShadowUpdate>3&&daylight>.01){
    renderer.shadowMap.needsUpdate=true;lastShadowUpdate=time;
  }
}

const lampPositions=[];
function lamp(x,z,base=terrain(x,z),warm=true) {
  cylinder(x,base+1.3,z,.055,.08,2.6,0x33444b,6);
  box(x,base+2.6,z,.48,.28,.48,warm?0xffbc69:0x64d9e8,false,warm?0xff8e35:0x2abbd4);
  box(x,base+2.81,z,.62,.10,.62,0x34434b);
  lampPositions.push([x,base+2.5,z,warm]);
}
// Boardwalk and harbour pier.
const dockY=1.15;
box(0,dockY-.18,71,11,.36,32,0x61594b);
for(let z=55.3;z<87;z+=.85) box(0,dockY+.012,z,10.8,.025,.055,0x303d3e);
for(const x of [-5,5]) {
  for(let z=57;z<=86;z+=4) {
    cylinder(x,.05,z,.20,.23,3.1,0x464b46,7);
    cylinder(x,dockY+.22,z,.26,.26,.13,0x89928a,8);
  }
  for(let z=57;z<=85;z+=8) lamp(x,z,dockY);
}
// Moored survey boat, a visible destination.
const hull=cylinder(0,.02,90,2.2,1.3,.85,0x304b57,8); hull.scale.z=2.5;
box(0,.54,90,3.1,.20,7.2,0x6d7469);
box(0,1.35,89.2,2.5,1.5,2.6,0x52656b);
box(0,1.7,87.86,1.9,.55,.08,0x68baca,false,0x28788d);
box(0,2.17,89.2,2.8,.20,2.9,0x263e4a);
// Village cottages and their pitched roofs.
function cottage(x,z,w,d,tint) {
  const y=terrain(x,z);
  box(x,y+.12,z,w+.6,.5,d+.6,0x475051);
  box(x,y+1.65,z,w,3.1,d,tint,true);
  const roof=mesh(new THREE.ConeGeometry(1,1,4),mat(0x514945),x,y+3.75,z);
  roof.rotation.y=Math.PI/4; roof.scale.set(w/Math.sqrt(2)+.55,1.7,d/Math.sqrt(2)+.55);
  for(const side of [-1,1]){
    box(x,y+3.02,z+side*(d/2+.23),w+.8,.16,.18,0x4a5555);
    box(x+side*(w/2+.23),y+3.02,z,.18,.16,d+.8,0x4a5555);
  }
  box(x,y+4.55,z,.17,.12,.23,0x66524a);
  box(x+w*.23,y+1.0,z+d/2+.035,.88,1.9,.12,0x303e40);
  for(const dx of [-w*.28,0]) {
    box(x+dx,y+1.9,z+d/2+.07,.8,.82,.12,0xffc57c,false,0xf89a47);
    box(x+dx,y+1.9,z+d/2+.14,.055,.84,.06,0x4a4540);
    box(x+dx,y+1.9,z+d/2+.15,.85,.05,.07,0x4a4540);
    for(const sy of [-1,1])box(x+dx,y+1.9+sy*.45,z+d/2+.12,.98,.09,.16,0x554b42);
    for(const sx of [-1,1])box(x+dx+sx*.45,y+1.9,z+d/2+.12,.09,.91,.16,0x554b42);
  }
  for(let k=0;k<5;k++)box(x-w/2-.025,y+.55+k*.52,z,.055,.035,d-.15,0x605e51);
  box(x-w*.25,y+4.45,z-.6,.55,1.15,.55,0x65544b);
  box(x-w*.25,y+5.03,z-.6,.72,.13,.72,0x414a49);
}
for(const [x,z] of [[-27,8],[-38,9],[-29,-5],[-42,-5],[-25,-20],[-40,-21],[-16,0]])
  cottage(x,z,5.4+random()*1.2,5.5+random(),[0x777466,0x68776d,0x827564][Math.floor(random()*3)]);
// Warehouse and stacked cargo.
{
  const x=29,z=1,y=terrain(x,z);
  box(x,y+2.7,z,15,5.4,19,0x566b70,true);
  box(x,y+5.5,z,15.8,.45,19.8,0x334b57);
  for(let i=-6;i<=6;i+=1.3) box(x+i,y+5.77,z,.16,.12,19.5,0x708189);
  for(let k=-8.5;k<=8.5;k+=.8){
    box(x+7.54,y+2.7,z+k,.10,5.05,.12,0x71838a);
    if(Math.abs(k-1)>3)box(x-7.54,y+2.7,z+k,.10,5.05,.12,0x71838a);
  }
  for(const sx of [-1,1])for(let k=-6.5;k<=6.5;k+=.8)
    box(x+k,y+2.7,z+sx*9.54,.12,5.05,.10,0x71838a);
  for(const k of [-5,0,5]){
    box(x+k,y+4.3,z+9.60,2.7,.8,.14,0x2b414a);
    for(let l=0;l<3;l++)box(x+k,y+4.05+l*.23,z+9.71,2.45,.07,.10,0x75858a);
  }
  box(x-7.56,y+2,z+1,.12,3.8,5.3,0x293e49);
  for(let i=0;i<8;i++) box(x-7.65,y+.35+i*.47,z+1,.10,.09,5.0,0x566873);
  for(let i=0;i<4;i++) {
    const X=19+(i%2)*3.2,Z=15+Math.floor(i/2)*3.2,Y=terrain(X,Z);
    box(X,Y+1.05,Z,2.8,2.1,2.8,i%2?0x536e76:0x84644b,true);
    box(X,Y+2.12,Z,2.7,.12,2.7,0x45545b);
    for(const s of [-1,1]){
      box(X+s*1.25,Y+1.05,Z+1.43,.12,2,.08,0x78817c);
      box(X,Y+1.05+s*.85,Z+1.43,2.6,.12,.08,0x78817c);
    }
  }
}
// Lighthouse on the northern ridge.
{
  const x=-3,z=-51,y=terrain(x,z);
  cylinder(x,y+.25,z,4,4.6,.7,0x555e60,12);
  for(let i=0;i<5;i++) cylinder(x,y+.6+i*2.05+1.025,z,2.1-i*.18,2.3-i*.18,2.05,
    i%2?0x97634f:0xb4ada0,12);
  cylinder(x,y+11,z,2.25,2.25,.30,0x40515b,12);
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,b=(i+1)*Math.PI/6,R=2.1;
    const ax=x+Math.cos(a)*R,az=z+Math.sin(a)*R;
    const bx=x+Math.cos(b)*R,bz=z+Math.sin(b)*R;
    cylinder(ax,y+11.55,az,.045,.045,1.0,0x52646a,5);
    const rail=box((ax+bx)/2,y+12.02,(az+bz)/2,Math.hypot(bx-ax,bz-az),.07,.07,0x71828a);
    rail.rotation.y=-Math.atan2(bz-az,bx-ax);
  }
  cylinder(x,y+12,z,1.2,1.2,1.8,0x87e9ec,10,0x4bd0db);
  cylinder(x,y+13.1,z,.2,1.8,.85,0x344b54,12);
  colliders.push({x,z,hw:2.3,hd:2.3,top:y+13});
  const light=new THREE.SpotLight(0x8ce8ef,65,45,.23,.6,1.5);
  light.position.set(x,y+12,z); scene.add(light,light.target);
  lighthouseLight=light;
}
// Walking paths link the four landmarks.
const routes=[
  [[0,56],[0,35],[-8,15],[-15,-4],[-23,-15]],
  [[0,35],[17,21],[19,5],[19,-16],[2,-31],[-3,-46]],
  [[-15,-4],[-5,-13],[19,-16]]
];
function pathStrip(points) {
  const positions=[];
  for(let i=1;i<points.length;i++) {
    const [ax,az]=points[i-1], [bx,bz]=points[i];
    const dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz), nx=-dz/len*1.2,nz=dx/len*1.2;
    const count=Math.ceil(len/1.5);
    const p=(t,s)=>{const x=ax+dx*t+nx*s,z=az+dz*t+nz*s;return [x,terrain(x,z)+.07,z];};
    for(let j=0;j<count;j++) {
      const a=p(j/count,-1),b=p(j/count,1),c=p((j+1)/count,1),d=p((j+1)/count,-1);
      positions.push(...a,...b,...c,...a,...c,...d);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.computeVertexNormals();
  const m=mesh(g,mat(0x756e5b),0,0,0);m.castShadow=false;
}
routes.forEach(pathStrip);
function pathDistance(x,z) {
  let min=Infinity;
  for(const route of routes) for(let i=1;i<route.length;i++) {
    const [a,b]=route[i-1],[c,d]=route[i],dx=c-a,dz=d-b;
    const t=clamp(((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz),0,1);
    min=Math.min(min,Math.hypot(x-a-t*dx,z-b-t*dz));
  }
  return min;
}
// Uneven rings give the pines a layered, wind-shaped silhouette.
function pineGeometry() {
  const p=[];
  const ring=(i,r,y,phase)=>{
    const a=i*Math.PI*2/7+phase,variation=.86+hash(i+5,Math.round(y*100))*.25;
    return [Math.cos(a)*r*variation,y,Math.sin(a)*r*variation];
  };
  for(let tier=0;tier<3;tier++) {
    const y=tier*.28, r=1-tier*.20, phase=tier*.38;
    for(let i=0;i<7;i++){
      const a=ring(i,r,y,phase),b=ring((i+1)%7,r,y,phase);
      const tip=[.06,y+.61,0];
      p.push(...a,...tip,...b);
      p.push(...b,...a,0,y-.09,0);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.computeVertexNormals();return g;
}
const pineGeo=pineGeometry();
const rockGeo=new THREE.DodecahedronGeometry(1,0);
for(let x=-63;x<=63;x+=4.5) for(let z=-74;z<=74;z+=4.5) {
  const X=x+(random()-.5)*3,Z=z+(random()-.5)*3,Y=terrain(X,Z);
    if(Y<.05||pathDistance(X,Z)<3.4||Math.hypot(X+3,Z+51)<8||
    (Math.abs(X)<15&&Z> -36&&Z<48)||
    colliders.some(o=>Math.abs(X-o.x)<o.hw+2&&Math.abs(Z-o.z)<o.hd+2)||
    (Math.abs(X)<9&&Z>48)) continue;
  if(random()<.63&&Y>1.1) {
    const height=2.8+random()*2.4;
    cylinder(X,Y+.7,Z,.12,.18,1.5,0x504b40,5);
    const tree=mesh(pineGeo,mat(random()<.5?0x315c4d:0x396854),X,Y+height*.22,Z);
    tree.scale.set(height*.29,height*.75,height*.29);tree.rotation.y=random()*Math.PI*2;
    colliders.push({x:X,z:Z,hw:.24,hd:.24,top:Y+1.5});
  } else if(random()<.46) {
    const rock=mesh(rockGeo,mat(0x485b61),X,Y+.18,Z);
    rock.scale.set(.45+random()*1.2,.3+random()*.85,.5+random()*1.1);
    rock.rotation.y=random()*Math.PI;
  }
}
for(const [x,z] of [[-8,35],[-15,15],[-22,-10],[14,26],[18,-12],[5,-31],[-3,-43]]) {
  const y=terrain(x,z);
  cylinder(x,y+1.15,z,.06,.09,2.3,0x344950,6);
  box(x,y+2.35,z,.4,.34,.4,0xffc27c,false,0xff9b48);
  box(x,y+2.56,z,.53,.10,.53,0x344950);
}
for(const [x,z] of [[-15,9],[15,-5]]) {
  // Survey equipment marks future generator locations.
  const y=terrain(x,z);
  box(x,y+.10,z,2.7,.24,2.1,0x3b4d51);
  box(x,y+.70,z,1.8,1.1,1.35,0x67766c,true);
  box(x,y+1.28,z,1.95,.14,1.48,0x33474c);
  box(x,y+.84,z+.69,.8,.24,.04,0x62a6a6,false,0x28646e);
}
// Loose stones and shallow rain pools along the walking routes.
const puddleMaterial=new THREE.MeshStandardMaterial({
  color:0x46626b,metalness:.65,roughness:.18,normalMap:metalMaps.normalMap,
  normalScale:new THREE.Vector2(.12,.12)
});
const puddleGeo=new THREE.CircleGeometry(1,12);
for(const route of routes)for(let i=1;i<route.length;i++){
  const [ax,az]=route[i-1],[bx,bz]=route[i];
  for(let t=.12;t<.95;t+=.13){
    const x=ax+(bx-ax)*t+(random()-.5)*2,z=az+(bz-az)*t+(random()-.5)*2;
    const y=terrain(x,z)+.085;
    if(random()<.34){
      const p=mesh(puddleGeo,puddleMaterial,x,y,z);
      p.rotation.x=-Math.PI/2;p.rotation.z=random()*Math.PI;
      p.scale.set(.28+random()*.43,.15+random()*.27,1);p.castShadow=false;
    }else{
      const stone=mesh(rockGeo,mat(0x6a726b),x,y,z);
      const s=.07+random()*.15;stone.scale.set(s,s*.45,s*.8);stone.rotation.y=random()*6.28;
    }
  }
}
// Warm harbour and village accents.
for(const [x,z,color,intensity] of [[-28,7,0xffae60,48],[23,7,0x80d4ff,55],[0,65,0xffb76b,38]]) {
  const l=new THREE.PointLight(color,intensity,19,2);
  l.position.set(x,Math.max(terrain(x,z),z>55?1.15:-2)+3,z);scene.add(l);
}
// A trail sign at the harbour junction.
{
  const x=2.8,z=29,y=terrain(x,z);
  cylinder(x,y+1,z,.09,.12,2,0x514e43,7);
  box(x,y+1.8,z,2.3,1.0,.18,0x31434a);
  const sign=document.createElement('canvas');sign.width=512;sign.height=220;
  const c=sign.getContext('2d');c.fillStyle='#20343d';c.fillRect(0,0,512,220);
  c.strokeStyle='#8bb3b4';c.lineWidth=8;c.strokeRect(5,5,502,210);
  c.fillStyle='#d2e6dc';c.font='bold 39px sans-serif';
  c.fillText('←  VILLAGE',24,60);c.fillText('→  WAREHOUSE',24,121);c.fillText('↑  LIGHTHOUSE',24,182);
  const tex=new THREE.CanvasTexture(sign);tex.colorSpace=THREE.SRGBColorSpace;
  mesh(new THREE.PlaneGeometry(2.18,.90),new THREE.MeshBasicMaterial({map:tex}),x,y+1.8,z+.096);
}
// Merge static meshes by material to keep draw calls low on phones.
const blockerBoxes=colliders.filter(c=>c.hw>1&&c.hd>1).map(c=>
  new THREE.Box3(new THREE.Vector3(c.x-c.hw,-4,c.z-c.hd),new THREE.Vector3(c.x+c.hw,c.top,c.z+c.hd)));
scene.updateMatrixWorld(true);
const batches=new Map(), originals=[];
scene.traverse(o=>{
  if(!o.isMesh||o===ground||o===water||o===sky||!o.material.isMeshStandardMaterial) return;
  let batch=batches.get(o.material);
  if(!batch){batch={positions:[],normals:[],uv:[]};batches.set(o.material,batch);}
  const g=(o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone());
  g.applyMatrix4(o.matrixWorld);
  const p=g.getAttribute('position'),n=g.getAttribute('normal');
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),nx=n.getX(i),ny=n.getY(i),nz=n.getZ(i);
    batch.positions.push(x,y,z);batch.normals.push(nx,ny,nz);
    const ax=Math.abs(nx),ay=Math.abs(ny),az=Math.abs(nz),scale=.45;
    if(ay>=ax&&ay>=az)batch.uv.push(x*scale,z*scale);
    else if(ax>=az)batch.uv.push(z*scale,y*scale);
    else batch.uv.push(x*scale,y*scale);
  }
  originals.push(o);g.dispose();
});
for(const o of originals) scene.remove(o);
for(const [material,b] of batches) {
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(b.positions,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(b.normals,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(b.uv,2));
  const m=mesh(g,material,0,0,0);m.castShadow=!touch;m.receiveShadow=!touch;
}
// Ground cover is a single mesh with tapered, individually bent blades.
{
  const positions=[],colors=[];
  const low=new THREE.Color(0x294638),high=new THREE.Color(0x56765a);
  for(let i=0;i<4300;i++){
    const x=(random()-.5)*122,z=(random()-.5)*145,y=terrain(x,z);
    if(y<.35||pathDistance(x,z)<1.65||colliders.some(c=>Math.abs(x-c.x)<c.hw+.4&&Math.abs(z-c.z)<c.hd+.4))continue;
    const tint=low.clone().lerp(high,random()*.75),height=.15+random()*.42;
    for(let j=0;j<4;j++){
      const angle=random()*Math.PI*2,dx=Math.cos(angle),dz=Math.sin(angle);
      const X=x+dx*.12,Z=z+dz*.12,w=.035+random()*.025;
      positions.push(X-dz*w,y-.04,Z+dx*w,X+dz*w,y-.04,Z-dx*w,
        X+dx*height*.38,y+height*(.7+random()*.3),Z+dz*height*.38);
      for(let k=0;k<3;k++)colors.push(tint.r,tint.g,tint.b);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();
  const cover=new THREE.Mesh(g,new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:1}));
  scene.add(cover);
}
// The lighthouse sweep illuminates the height fog in the composite.
const beaconOrigin=lighthouseLight.position.clone();
const beamDir=new THREE.Vector3();
const effects=new IslandEffects(renderer,touch);

// Third-person surveyor, with an articulated walk cycle.
const avatar=new THREE.Group();scene.add(avatar);
function part(parent,geo,color,x,y,z) {
  const m=new THREE.Mesh(geo,mat(color));m.position.set(x,y,z);parent.add(m);return m;
}
const joint=(p,x,y,z)=>{const g=new THREE.Group();p.add(g);g.position.set(x,y,z);return g;};
const body=joint(avatar,0,0,0);
const round=new THREE.SphereGeometry(1,10,7);
const tapered=new THREE.CylinderGeometry(.78,1,1,8);
part(body,tapered,0x526e76,0,1.16,0).scale.set(.32,.61,.22);
part(body,round,0x344a52,0,.83,0).scale.set(.26,.18,.19);
part(body,tapered,0x263b43,0,.87,0).scale.set(.27,.10,.20);
part(body,round,0x253d49,0,1.18,.19).scale.set(.24,.34,.16);
part(body,boxGeo,0x49606a,0,1.18,.29).scale.set(.34,.40,.12);
for(const s of [-1,1]){
  part(body,boxGeo,0x263941,s*.20,1.20,.21).scale.set(.055,.55,.075);
  part(body,boxGeo,0x80908a,s*.15,1.02,.36).scale.set(.05,.08,.035);
}
part(body,boxGeo,0x75d9cf,0,1.27,.36).scale.set(.21,.045,.025);
part(body,round,0x617d83,0,1.64,0).scale.set(.235,.27,.24);
part(body,round,0x203842,0,1.65,-.16).scale.set(.20,.13,.14);
part(body,boxGeo,0x759094,0,1.83,0).scale.set(.11,.05,.30);
const legs=[],arms=[];
for(const s of [-1,1]) {
  const leg=joint(body,s*.16,.77,0);legs.push(leg);
  part(leg,tapered,0x405963,0,-.20,0).scale.set(.115,.39,.13);
  part(leg,round,0x53656a,0,-.39,-.035).scale.set(.105,.105,.115);
  part(leg,tapered,0x344c56,0,-.56,0).scale.set(.09,.32,.10);
  part(leg,round,0x273a43,0,-.69,-.06).scale.set(.11,.085,.21);
  part(leg,boxGeo,0x23343b,0,-.75,-.06).scale.set(.20,.045,.33);
  const arm=joint(body,s*.39,1.36,0);arms.push(arm);
  part(arm,round,0x647d82,0,-.035,0).scale.set(.14,.15,.15);
  part(arm,tapered,0x526e76,0,-.23,0).scale.set(.095,.34,.10);
  part(arm,tapered,0x405962,0,-.47,0).scale.set(.085,.24,.09);
  part(arm,round,0x33434a,0,-.63,0).scale.set(.078,.105,.085);
}
// Bake each joint's local pieces together, leaving the joints free to animate.
for(const jointGroup of [body,...legs,...arms]){
  const groups=new Map();
  for(const child of [...jointGroup.children]){
    if(!child.isMesh)continue;
    child.updateMatrix();
    const g=child.geometry.index?child.geometry.toNonIndexed():child.geometry.clone();
    g.applyMatrix4(child.matrix);
    if(!groups.has(child.material))groups.set(child.material,[]);
    groups.get(child.material).push(g);jointGroup.remove(child);
  }
  for(const [material,pieces] of groups){
    const g=new THREE.BufferGeometry();
    for(const name of ['position','normal','uv']){
      const arrays=pieces.map(p=>p.getAttribute(name)).filter(Boolean);
      if(!arrays.length)continue;
      const data=new Float32Array(arrays.reduce((n,a)=>n+a.array.length,0));
      let offset=0;for(const a of arrays){data.set(a.array,offset);offset+=a.array.length;}
      g.setAttribute(name,new THREE.BufferAttribute(data,arrays[0].itemSize));
    }
    jointGroup.add(new THREE.Mesh(g,material));pieces.forEach(p=>p.dispose());
  }
}
const blob=mesh(new THREE.CircleGeometry(.52,20),new THREE.MeshBasicMaterial({
  color:0x07131c,transparent:true,opacity:.4,depthWrite:false
}),0,0,0);
blob.rotation.x=-Math.PI/2;
// Rain is one line batch, animated in the vertex shader.
const rainCount=touch?650:1200, rainPos=[];
for(let i=0;i<rainCount;i++) {
  const x=(random()-.5)*150,y=random()*34,z=(random()-.5)*175;
  rainPos.push(x,y,z,x-.10,y+.60,z);
}
const rainGeo=new THREE.BufferGeometry();
rainGeo.setAttribute('position',new THREE.Float32BufferAttribute(rainPos,3));
const rainUniforms={uTime:{value:0}};
const rain=new THREE.LineSegments(rainGeo,new THREE.ShaderMaterial({
  uniforms:rainUniforms,transparent:true,depthWrite:false,
  vertexShader:`uniform float uTime; varying float a; void main(){
    vec3 p=position; p.y=mod(p.y-uTime*13.,34.);
    p.x=mod(p.x+uTime*2.+75.,150.)-75.;
    float d=distance(cameraPosition,p); a=(1.-smoothstep(8.,38.,d))*.32;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`,
  fragmentShader:`varying float a; void main(){gl_FragColor=vec4(.60,.79,.88,a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`
}));
rain.frustumCulled=false;scene.add(rain);
// Static island radar, drawn once at a fixed resolution.
const map=$('map'),ctx=map.getContext('2d'),base=document.createElement('canvas');
base.width=base.height=220;
const mc=base.getContext('2d'),mx=x=>110+x*1.13,mz=z=>101+z*1.07;
mc.fillStyle='#102c3b';mc.fillRect(0,0,220,220);
for(let x=-72;x<72;x+=2) for(let z=-84;z<84;z+=2) {
  const y=terrain(x,z);
  if(y<-.55)continue;
  mc.fillStyle=y<.8?'#8b8767':y>4?'#567063':'#355c50';
  mc.fillRect(mx(x),mz(z),3.1,3.1);
}
mc.strokeStyle='#a69b78';mc.lineWidth=2.2;
for(const route of routes) {mc.beginPath();route.forEach(([x,z],i)=>i?mc.lineTo(mx(x),mz(z)):mc.moveTo(mx(x),mz(z)));mc.stroke();}
mc.fillStyle='#887a61';mc.fillRect(mx(-5.5),mz(55),12,35);
const landmarks=[[-27,0,'V'],[29,1,'W'],[-3,-51,'L'],[0,76,'H']];
for(const [x,z,label] of landmarks) {
  mc.fillStyle='#ffd18b';mc.beginPath();mc.arc(mx(x),mz(z),4,0,Math.PI*2);mc.fill();
  mc.fillStyle='#10232a';mc.font='bold 7px monospace';mc.textAlign='center';mc.fillText(label,mx(x),mz(z)+2.5);
}
mc.strokeStyle='#93c4cf22';mc.lineWidth=1;
for(let i=0;i<220;i+=22){mc.beginPath();mc.moveTo(i,0);mc.lineTo(i,220);mc.moveTo(0,i);mc.lineTo(220,i);mc.stroke();}
function groundAt(x,z) {
  const h=terrain(x,z);
  return Math.abs(x)<=5.5&&z>=55&&z<=87?Math.max(h,1.15):h;
}
function canMove(x,z) {
  if(groundAt(x,z)<-.18) return false;
  return !colliders.some(c=>Math.abs(x-c.x)<c.hw+.32&&Math.abs(z-c.z)<c.hd+.32);
}
const player={x:0,z:42,y:groundAt(0,42),yaw:0,pitch:-.20,vy:0};
let active=false,clock=0,stride=0,grounded=true,stickX=0,stickY=0,stickId=null,lookId=null,lastLookX=0,lastLookY=0;
const keys=new Set(),camPos=new THREE.Vector3(),desired=new THREE.Vector3(),anchor=new THREE.Vector3();
const ray=new THREE.Ray(),hit=new THREE.Vector3();
function resize() {
  const w=game.clientWidth,h=game.clientHeight;
  renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
}
addEventListener('resize',resize);resize();
function jump(){if(active&&grounded){player.vy=5.2;grounded=false;}}
function start() {
  active=true;overlay.hidden=true;keys.clear();
  if(!touch&&canvas.requestPointerLock) {
    try {const p=canvas.requestPointerLock();if(p?.catch)p.catch(()=>{});} catch {}
  }
}
function pause() {
  if(!active)return;
  active=false;keys.clear();stickX=stickY=0;stickId=lookId=null;
  $('knob').style.transform='';overlay.hidden=false;
  $('overlay-title').innerHTML='SURVEY <span>PAUSED</span>';
  $('overlay-copy').textContent='Your island survey is paused.';
  $('start').innerHTML='Resume survey <span>→</span>';
  if(document.pointerLockElement===canvas)document.exitPointerLock();
}
$('start').addEventListener('click',start);
$('pause').addEventListener('click',pause);
$('jump').addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();jump();});
document.addEventListener('pointerlockchange',()=>{if(!document.pointerLockElement&&active&&!touch)pause();});
addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
addEventListener('keydown',e=>{
  if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
  if(e.code==='Escape'){pause();return;}
  if(!active)return;
  if(e.code==='Space'&&!e.repeat)jump();
  keys.add(e.code);
});
addEventListener('keyup',e=>keys.delete(e.code));
function look(dx,dy) {
  player.yaw+=dx*(touch?.005:.0025);
  player.pitch=clamp(player.pitch-dy*(touch?.004:.0025),-.9,.4);
}
document.addEventListener('mousemove',e=>{if(active&&!touch&&document.pointerLockElement===canvas)look(e.movementX,e.movementY);});
canvas.addEventListener('pointerdown',e=>{
  if(!active||(!touch&&document.pointerLockElement===canvas))return;
  lookId=e.pointerId;lastLookX=e.clientX;lastLookY=e.clientY;canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove',e=>{
  if(e.pointerId!==lookId)return;
  look(e.clientX-lastLookX,e.clientY-lastLookY);lastLookX=e.clientX;lastLookY=e.clientY;
});
for(const event of ['pointerup','pointercancel','lostpointercapture'])
  canvas.addEventListener(event,e=>{if(e.pointerId===lookId)lookId=null;});
const stick=$('stick');
function setStick(e) {
  const r=stick.getBoundingClientRect(),dx=e.clientX-r.left-r.width/2,dy=e.clientY-r.top-r.height/2;
  const length=Math.hypot(dx,dy),limit=r.width*.33,scale=length>limit?limit/length:1;
  stickX=dx*scale/limit;stickY=dy*scale/limit;
  $('knob').style.transform=`translate(${dx*scale}px,${dy*scale}px)`;
}
stick.addEventListener('pointerdown',e=>{if(!active)return;e.preventDefault();stickId=e.pointerId;stick.setPointerCapture(e.pointerId);setStick(e);});
stick.addEventListener('pointermove',e=>{if(e.pointerId===stickId)setStick(e);});
for(const event of ['pointerup','pointercancel','lostpointercapture'])stick.addEventListener(event,e=>{
  if(e.pointerId===stickId){stickId=null;stickX=stickY=0;$('knob').style.transform='';}
});
function update(dt) {
  let f=(keys.has('KeyW')||keys.has('ArrowUp')?1:0)-(keys.has('KeyS')||keys.has('ArrowDown')?1:0)-stickY;
  let s=(keys.has('KeyD')||keys.has('ArrowRight')?1:0)-(keys.has('KeyA')||keys.has('ArrowLeft')?1:0)+stickX;
  const len=Math.hypot(f,s);if(len>1){f/=len;s/=len;}
  const speed=keys.has('ShiftLeft')||keys.has('ShiftRight')?7.2:4.6;
  const dx=(Math.sin(player.yaw)*f+Math.cos(player.yaw)*s)*speed*dt;
  const dz=(-Math.cos(player.yaw)*f+Math.sin(player.yaw)*s)*speed*dt;
  // Substeps prevent tunnelling through walls after a slow frame.
  const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.16));
  for(let i=0;i<n;i++) {
    if(canMove(player.x+dx/n,player.z))player.x+=dx/n;
    if(canMove(player.x,player.z+dz/n))player.z+=dz/n;
  }
  const floor=groundAt(player.x,player.z);
  if(grounded&&player.y-floor<.5){player.y=floor;player.vy=0;}
  else {grounded=false;player.vy-=14*dt;player.y+=player.vy*dt;
    if(player.y<=floor){player.y=floor;player.vy=0;grounded=true;}}
  if(len>.04)stride+=dt*(speed>5?13:9);
  const swing=len>.04&&grounded?Math.sin(stride)*.65*Math.min(len,1):0;
  legs[0].rotation.x=swing;legs[1].rotation.x=-swing;
  arms[0].rotation.x=-swing*.7;arms[1].rotation.x=swing*.7;
  avatar.position.set(player.x,player.y,player.z);avatar.rotation.y=-player.yaw;
  blob.position.set(player.x,floor+.035,player.z);
}
function updateCamera(dt,instant=false) {
  const d=touch?5.1:4.5,cp=Math.cos(player.pitch);
  anchor.set(player.x,player.y+1.38,player.z);
  desired.set(player.x-Math.sin(player.yaw)*cp*d,player.y+1.38-Math.sin(player.pitch)*d,
    player.z+Math.cos(player.yaw)*cp*d);
  ray.origin.copy(anchor);ray.direction.copy(desired).sub(anchor).normalize();
  let distance=anchor.distanceTo(desired);
  for(const b of blockerBoxes) if(ray.intersectBox(b,hit))distance=Math.min(distance,Math.max(.45,anchor.distanceTo(hit)-.22));
  desired.copy(anchor).addScaledVector(ray.direction,distance);
  desired.y=Math.max(desired.y,groundAt(desired.x,desired.z)+.35);
  if(instant)camPos.copy(desired);else camPos.lerp(desired,1-Math.exp(-13*dt));
  camera.position.copy(camPos);
  camera.lookAt(player.x+Math.sin(player.yaw)*1.15,player.y+1.38+Math.sin(player.pitch)*1.15,
    player.z-Math.cos(player.yaw)*1.15);
  sky.position.copy(camera.position);
}
function drawMap() {
  ctx.clearRect(0,0,220,220);ctx.drawImage(base,0,0);
  ctx.save();ctx.translate(mx(player.x),mz(player.z));ctx.rotate(-player.yaw);
  ctx.fillStyle='#91ffe0';ctx.strokeStyle='#0b242d';ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(0,-7);ctx.lineTo(5,5);ctx.lineTo(0,3);ctx.lineTo(-5,5);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
  const zone=player.z>48?'HARBOUR':player.z< -32?'LIGHTHOUSE':player.x>12?'WAREHOUSE':player.x< -10?'VILLAGE':'ISLAND TRAIL';
  $('zone').textContent=zone;
}
update(0);updateCamera(0,true);drawMap();
const timer=new THREE.Clock();let mapClock=0,qualityTime=0,qualityFrames=0,ratio=maxRatio;
function frame() {
  requestAnimationFrame(frame);
  const elapsed=timer.getDelta(),dt=Math.min(elapsed,.1);clock+=dt;
  // Adjust resolution slowly to keep input responsive on slower devices.
  if(elapsed<.25&&!document.hidden){
    qualityTime+=elapsed;qualityFrames++;
    if(qualityTime>3){
      const fps=qualityFrames/qualityTime;
      const next=fps<38?Math.max(Math.min(maxRatio,.85),ratio-.10):fps>56?Math.min(maxRatio,ratio+.05):ratio;
      if(Math.abs(next-ratio)>.01){ratio=next;renderer.setPixelRatio(ratio);resize();}
      qualityTime=0;qualityFrames=0;
    }
  }
  rainUniforms.uTime.value=clock;waterUniforms.uTime.value=clock;
  updateWeather(clock);
  const sweep=clock*.22;
  beamDir.set(Math.cos(sweep),-.12,Math.sin(sweep)).normalize();
  lighthouseLight.target.position.copy(beaconOrigin).addScaledVector(beamDir,30);
  if(active)update(dt);
  updateCamera(dt);
  mapClock+=dt;if(mapClock>.12){drawMap();mapClock=0;}
  effects.render(scene,camera,beaconOrigin,beamDir,daylight);
  if(!touch&&renderer.shadowMap.autoUpdate){renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=false;}
}
frame();
