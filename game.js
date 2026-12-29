(() => {
  'use strict';
  const world=document.getElementById('world'), hud=document.getElementById('hud');
  const h= hud.getContext('2d'), intro=document.getElementById('intro');
  const deploy=document.getElementById('deploy'), session=document.getElementById('session');
  const gl=world.getContext('webgl',{alpha:false,antialias:true,powerPreference:'high-performance'});
  if(!gl){document.getElementById('error').hidden=false;deploy.disabled=true;return;}
  window.addEventListener('error',()=>{
    document.getElementById('error').textContent='The 3D renderer could not start. Try a browser with WebGL hardware acceleration enabled.';
    document.getElementById('error').hidden=false;deploy.disabled=true;
  },{once:true});
  const PI=Math.PI, TAU=PI*2, sin=Math.sin, cos=Math.cos;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const mul=(a,k)=>a.map(v=>v*k), dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const norm=a=>mul(a,1/(Math.hypot(...a)||1));
  const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)/255);
  const colors={steel:rgb('#344954'),edge:rgb('#607781'),dark:rgb('#142630'),black:rgb('#101d27'),
    cyan:rgb('#4fffe0'),blue:rgb('#4c9ee8'),amber:rgb('#ffb45d'),red:rgb('#ff5038'),
    teal:rgb('#26777d'),rust:rgb('#92573d'),navy:rgb('#315878')};
  let seed=7123;
  const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
  function program(v,f){const p=gl.createProgram();gl.attachShader(p,shader(gl.VERTEX_SHADER,v));
    gl.attachShader(p,shader(gl.FRAGMENT_SHADER,f));gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;}
  const scene=program(`
    attribute vec3 aPos; attribute vec3 aNormal; attribute vec3 aColor; attribute float aMat;
    uniform mat4 uVP; uniform mat4 uLightVP;
    varying vec3 vPos; varying vec3 vNormal; varying vec3 vColor; varying float vMat; varying vec4 vShadow;
    void main(){vPos=aPos;vNormal=aNormal;vColor=aColor;vMat=aMat;
      vShadow=uLightVP*vec4(aPos,1.0);gl_Position=uVP*vec4(aPos,1.0);}
  `,`
    precision highp float;
    varying vec3 vPos; varying vec3 vNormal; varying vec3 vColor; varying float vMat; varying vec4 vShadow;
    uniform vec3 uEye; uniform float uTime;
    uniform sampler2D uShadow; uniform float uShadowTexel; uniform float uShadowEnabled;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}
    float unpackDepth(vec4 d){return dot(d,vec4(1.0,1.0/256.0,1.0/65536.0,1.0/16777216.0));}
    float visibility(vec3 n){
      if(uShadowEnabled<0.5)return 1.0;
      vec3 p=vShadow.xyz/vShadow.w*0.5+0.5;
      if(p.x<=0.0||p.x>=1.0||p.y<=0.0||p.y>=1.0||p.z<=0.0||p.z>=1.0)return 1.0;
      float bias=0.00035+0.0009*(1.0-max(dot(n,normalize(vec3(-60.0,110.0,64.0))),0.0));
      float sum=0.0;
      for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
        float d=unpackDepth(texture2D(uShadow,p.xy+vec2(float(x),float(y))*uShadowTexel));
        sum+=p.z-bias<=d?1.0:0.0;
      }
      return sum/9.0;
    }
    void light(inout vec3 diffuse,inout vec3 spec,vec3 pos,vec3 col,vec3 n,vec3 view,float power){
      vec3 d=pos-vPos;float dist=length(d);vec3 l=d/max(dist,0.01);
      float att=power/(1.0+dist*dist*0.22);
      diffuse+=col*max(dot(n,l),0.0)*att;
      spec+=col*pow(max(dot(n,normalize(l+view)),0.0),38.0)*att;
    }
    void main(){
      vec3 n=normalize(vNormal),view=normalize(uEye-vPos),base=vColor;
      float wet=0.22;
      if(vMat>0.5&&vMat<1.5){
        vec2 p=vPos.xz;float grain=noise(p*9.0)*0.11+noise(p*1.7)*0.12;
        vec2 tile=abs(fract(p/2.0+0.5)-0.5);
        float seam=max(smoothstep(0.484,0.498,tile.x),smoothstep(0.484,0.498,tile.y));
        base*=0.78+grain;base*=1.0-seam*0.60;
        float puddle=smoothstep(0.32,0.72,noise(p*0.42)*0.65+noise(p*1.3)*0.35);
        wet=0.42+puddle*2.8;
        base*=1.0-puddle*0.13;
        float scratches=pow(noise(vec2(p.x*35.0,p.y*2.0)),12.0);
        base+=scratches*0.10;
        n=normalize(n+vec3((noise(p*5.0)-0.5)*0.065,0.0,(noise(p*5.0+9.0)-0.5)*0.065));
        vec2 cell=floor(p*1.8);vec2 q=fract(p*1.8)-0.5;
        float phase=fract(uTime*0.75+hash(cell));
        float ring=(1.0-smoothstep(0.012,0.045,abs(length(q)-phase*0.42)))*(1.0-phase);
        base+=ring*0.065;
      }else if(vMat>2.5&&vMat<3.5){
        float wave=sin(vPos.x*2.2+uTime*0.7+sin(vPos.z*1.4))+cos(vPos.z*3.1-uTime*0.6);
        n=normalize(vec3(wave*0.09,1.0,sin(vPos.z*4.0+uTime)*0.13));wet=2.2;
        base*=0.8+noise(vPos.xz*1.3)*0.3;
      }else if(vMat>1.5&&vMat<2.5){
        vec2 metalUV=vec2(vPos.x+vPos.z,vPos.y);
        float grain=noise(metalUV*16.0);
        float streak=noise(vec2(metalUV.x*8.0,metalUV.y*0.65));
        float wear=(1.0-smoothstep(0.05,0.85,vPos.y))*smoothstep(0.48,0.82,streak);
        base*=0.87+grain*0.12+streak*0.08;
        base=mix(base,base*vec3(1.16,0.72,0.48),wear*0.45);
        wet=0.36+grain*0.35+streak*0.35;
      }
      if(vMat>4.5){
        float craters=noise(vPos.xy*1.9)*0.2+noise(vPos.yz*5.0)*0.08;
        gl_FragColor=vec4(base*(0.85+craters),1.0);return;
      }
      if(vMat>3.5){gl_FragColor=vec4(base*1.35,1.0);return;}
      float sun=visibility(n);
      vec3 diffuse=vec3(0.23,0.33,0.43)+vec3(0.22,0.32,0.42)*sun*max(dot(n,normalize(vec3(-60.0,110.0,64.0))),0.0);
      vec3 spec=vec3(0.0);
      light(diffuse,spec,vec3(-19,4,-8),vec3(0.12,0.85,1.0),n,view,3.2);
      light(diffuse,spec,vec3(19,4,-8),vec3(1.0,0.48,0.15),n,view,3.2);
      light(diffuse,spec,vec3(-19,4,9),vec3(1.0,0.42,0.13),n,view,2.7);
      light(diffuse,spec,vec3(19,4,9),vec3(0.15,0.65,1.0),n,view,2.7);
      light(diffuse,spec,vec3(0,4,-14),vec3(0.18,1.0,0.75),n,view,3.0);
      light(diffuse,spec,vec3(0,3,14),vec3(0.2,0.65,1.0),n,view,1.5);
      float bay=floor((-vPos.z-22.0)/16.0);
      for(int j=0;j<2;j++){
        float index=bay+float(j);
        if(index>=0.0&&index<=5.0){
          float lampZ=-22.0-index*16.0;
          light(diffuse,spec,vec3(-18.15,4.2,lampZ),vec3(0.14,0.76,1.0),n,view,3.8);
          light(diffuse,spec,vec3(18.15,4.2,lampZ),vec3(1.0,0.46,0.14),n,view,3.8);
          light(diffuse,spec,vec3(0.0,5.8,lampZ-6.0),vec3(0.22,0.9,0.72),n,view,2.0);
        }
      }
      vec3 origin=vec3(-21.0,8.0,-12.0);
      vec3 beam=normalize(vec3(0.8+sin(uTime*0.31)*0.35,-0.34,0.5+cos(uTime*0.31)*0.48));
      vec3 ray=normalize(vPos-origin);float spot=smoothstep(0.965,0.994,dot(ray,beam));
      diffuse+=vec3(0.35,0.65,0.75)*spot*max(dot(n,-ray),0.0)*1.3;
      float fresnel=pow(1.0-max(dot(n,view),0.0),4.0);
      vec3 color=base*diffuse+spec*wet*(0.7+fresnel*0.45);
      color+=vec3(0.015,0.025,0.032)*fresnel*min(wet,2.0);
      float fog=smoothstep(24.0,135.0,length(uEye-vPos));
      color=mix(color,vec3(0.045,0.095,0.14),fog*0.91);
      gl_FragColor=vec4(color,1.0);
    }
  `);
  const sky=program(`
    attribute vec2 aPoint; varying vec2 vUV;
    void main(){vUV=aPoint*0.5+0.5;gl_Position=vec4(aPoint,0.999,1.0);}
  `,`
    precision mediump float; varying vec2 vUV; uniform vec2 uLook;
    float hash(vec2 p){return fract(sin(dot(p,vec2(43.1,79.7)))*4375.13);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.0),f.x),f.y);}
    void main(){vec2 p=vUV+uLook*vec2(0.08,0.12);
      float cloud=noise(p*6.0)*0.6+noise(p*14.0)*0.4;
      vec3 c=mix(vec3(0.045,0.095,0.14),vec3(0.009,0.023,0.047),smoothstep(0.38,1.0,vUV.y));
      c+=vec3(0.025,0.045,0.06)*cloud*smoothstep(0.4,0.9,vUV.y);
      gl_FragColor=vec4(c,1.0);}
  `);
  const skyBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,skyBuf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);

  // The scene is assembled from procedural meshes. Each vertex carries a material number.
  let vertices=[];
  function face(points,color,mat=0){
    const normal=norm(cross(sub(points[1],points[0]),sub(points[2],points[0])));
    for(const i of [0,1,2,0,2,3])vertices.push(...points[i],...normal,...color,mat);
  }
  function box(x,y,z,w,h,d,col,mat=0,ang=0){
    const a=cos(ang),b=sin(ang);
    const pt=(X,Y,Z)=>[x+X*a+Z*b,y+Y,z-X*b+Z*a];
    const X=w/2,Y=h/2,Z=d/2;
    const p=[pt(-X,-Y,-Z),pt(X,-Y,-Z),pt(X,Y,-Z),pt(-X,Y,-Z),
      pt(-X,-Y,Z),pt(X,-Y,Z),pt(X,Y,Z),pt(-X,Y,Z)];
    for(const f of [[1,0,3,2],[4,5,6,7],[0,4,7,3],[5,1,2,6],[3,7,6,2],[0,1,5,4]])
      face(f.map(i=>p[i]),col,mat);
  }
  function tube(x,y,z,r1,r2,height,col,mat=0,sides=10){
    for(let i=0;i<sides;i++){
      let a=i*TAU/sides,b=(i+1)*TAU/sides;
      const p=[x+cos(a)*r1,y-height/2,z+sin(a)*r1],q=[x+cos(b)*r1,y-height/2,z+sin(b)*r1];
      const r=[x+cos(b)*r2,y+height/2,z+sin(b)*r2],s=[x+cos(a)*r2,y+height/2,z+sin(a)*r2];
      face([q,p,s,r],col,mat);
      face([s,r,[x,y+height/2,z],[x,y+height/2,z]],col,mat);
    }
  }
  function beam(a,b,width,col,mat=0){
    const axis=norm(sub(b,a)),side=mul(norm(cross(axis,Math.abs(axis[1])>.9?[1,0,0]:[0,1,0])),width/2);
    const up=mul(norm(cross(axis,side)),width/2);
    const corners=p=>[add(add(p,side),up),add(sub(p,side),up),sub(sub(p,side),up),add(sub(p,up),side)];
    const A=corners(a),B=corners(b);
    for(let i=0;i<4;i++){const j=(i+1)%4;face([A[i],A[j],B[j],B[i]],col,mat);}
    face(A,col,mat);face(B,col,mat);
  }
  const solids=[];
  function solid(x,z,w,d){solids.push({x,z,w,d});}
  function contact(x,z,w,d,height=1.5){
    box(x,.012,z,w+.32,.018,d+.32,rgb('#344652'),2);
    box(x,.023,z,w+.12,.018,d+.12,colors.dark,2);
  }
  function container(x,z,w,d,col,id){
    solid(x,z,w,d);contact(x,z,w,d,3.1);box(x,1.55,z,w,3.1,d,col,2);
    for(const side of [-1,1]){
      box(x,0.16,z+side*d/2,w+0.06,.2,.12,colors.dark,2);
      box(x,3.02,z+side*d/2,w+0.06,.15,.12,colors.edge,2);
      for(let k=-w/2+.22;k<w/2;k+=.35)
        box(x+k,1.55,z+side*(d/2+.025),.075,2.7,.09,colors.steel,2);
      for(const end of [-1,1]){
        box(x+end*(w/2-.08),1.55,z+side*d/2,.16,3.15,.16,colors.edge,2);
        box(x+end*(w/2-.08),2.85,z+side*(d/2+.09),.12,.12,.04,colors.amber,4);
      }
    }
    for(let k=-w/2+.2;k<w/2;k+=.4)box(x+k,3.12,z,.07,.07,d-.18,colors.edge,2);
    // Identification plates on the end doors.
    box(x+w/2+.02,1.55,z,.05,2.8,d-.16,colors.dark,2);
    for(const s of [-1,1]){
      box(x+w/2+.07,1.55,z+s*d*.25,.05,2.55,d*.43,col,2);
      box(x+w/2+.12,1.55,z+s*d*.22,.08,2.2,.045,colors.edge,2);
    }
    box(x,2.48,z+d/2+.09,1.1,.42,.04,colors.dark,2);
    for(let i=0;i<id;i++)box(x-.38+i*.22,2.48,z+d/2+.12,.11,.22,.025,colors.cyan,4);
  }
  function crate(x,z,w,d,height){
    solid(x,z,w,d);contact(x,z,w,d,height);box(x,height/2,z,w,height,d,colors.steel,2);
    for(const s of [-1,1]){
      box(x+s*(w/2-.08),height/2,z,.13,height+.06,d+.06,colors.edge,2);
      box(x,height/2,z+s*d/2,w,.12,.09,colors.dark,2);
      beam([x-w/2+.13,.15,z+s*(d/2+.04)],[x+w/2-.13,height-.15,z+s*(d/2+.04)],.08,colors.edge,2);
      beam([x+w/2-.13,.15,z+s*(d/2+.04)],[x-w/2+.13,height-.15,z+s*(d/2+.04)],.08,colors.edge,2);
    }
    box(x,height+.03,z,w-.18,.06,d-.18,colors.dark,2);
    for(let k=-1;k<=1;k++)box(x+k*w*.24,height+.07,z,.07,.06,d-.25,colors.edge,2);
  }
  function lamp(x,z,col){
    tube(x,.15,z,.3,.24,.3,colors.dark,2);tube(x,2.15,z,.095,.075,4.2,colors.steel,2);
    beam([x,4.1,z],[x+(x<0?1:-1)*.8,4.35,z],.13,colors.edge,2);
    const xx=x+(x<0?1:-1)*.85;
    box(xx,4.32,z,.65,.22,.46,colors.dark,2);box(xx,4.18,z,.55,.07,.38,col,4);
    box(x,1.0,z,.2,.3,.2,col,4);
  }
  function warehouse(x,z,accent){
    const w=8,d=8,h=5.1,front=z+d/2;
    solid(x,z,w,d);contact(x,z,w,d,h);
    box(x,h/2,z,w,h,d,rgb('#52636a'),2);
    box(x,h+.08,z,w+.4,.2,d+.4,colors.dark,2);
    for(let k=-3.8;k<4;k+=.42){
      box(x+k,h+.21,z,.06,.09,d+.2,colors.edge,2);
      box(x+k,2.4,z-d/2-.04,.065,4.7,.08,colors.steel,2);
    }
    for(const s of [-1,1]){
      box(x+s*(w/2-.09),h/2,front,.19,h,.17,colors.edge,2);
      for(let k=-3.8;k<4;k+=.48)box(x+s*(w/2+.04),h/2,z+k,.08,h-.2,.065,colors.steel,2);
    }
    // Ribbed loading shutter, illuminated transom and roof ventilation.
    box(x,1.8,front+.04,3.8,3.6,.11,colors.dark,2);
    for(let y=.2;y<3.45;y+=.23)box(x,y,front+.12,3.5,.13,.06,colors.edge,2);
    for(const dx of [-2,2])box(x+dx,1.85,front+.12,.16,3.7,.17,colors.steel,2);
    box(x,3.7,front+.2,4.3,.18,.38,colors.steel,2);
    box(x,3.58,front+.3,3.6,.06,.12,accent,4);
    for(let k=-3;k<=3;k++){
      box(x+k*.9,4.48,front+.06,.72,.55,.1,colors.dark,2);
      box(x+k*.9,4.48,front+.12,.57,.37,.04,colors.blue,4);
    }
    for(const dz of [-2,1.5]){
      box(x,h+.45,z+dz,1.5,.45,1.1,colors.steel,2);
      for(let k=-2;k<=2;k++)box(x+k*.25,h+.7,z+dz,.1,.06,.9,colors.dark,2);
    }
  }

  // Water, floating pier and the steel deck.
  box(0,-1.25,-45,440,.25,440,rgb('#17465b'),3);
  box(0,-.67,0,48.5,1.2,32.5,colors.dark,2);
  box(0,-.08,0,48,.16,32,rgb('#637580'),1);
  // The working pier continues through the freight yards to the vault.
  box(0,-.67,-62,48.5,1.2,92,colors.dark,2);
  box(0,-.08,-62,48,.16,92,rgb('#637580'),1);
  for(const s of [-1,1]){
    box(s*24,.04,-62,.18,.12,92,colors.edge,2);
    for(let z=-16.4;z> -108;z-=.72)
      box(s*23.65,.013,z,.38,.025,.32,colors.amber,2,.45);
    for(let z=-18;z>=-107;z-=3){
      box(s*23.8,.55,z,.08,1.1,.08,colors.edge,2);
      box(s*23.8,.12,z,.3,.18,.3,colors.dark,2);
    }
    beam([s*23.8,1.05,-16],[s*23.8,1.05,-108],.07,colors.edge,2);
    beam([s*23.8,.5,-16],[s*23.8,.5,-108],.045,colors.steel,2);
  }
  box(0,.04,-108,48,.12,.18,colors.edge,2);
  for(let z=-18;z> -108;z-=4){
    for(const x of [-2.2,2.2])box(x,.008,z,.075,.018,1.5,rgb('#b9a56b'),2);
    for(const x of [-10,10])box(x,.009,z,.055,.018,1.3,rgb('#a9a173'),2);
  }
  for(const s of [-1,1]){
    box(s*24,.04,0,.18,.12,32,colors.edge,2);
    box(0,.04,s*16,48,.12,.18,colors.edge,2);
    for(let x=-23.5;x<24;x+=.72){
      box(x,.013,s*15.65,.32,.025,.38,colors.amber,2,.45);
    }
    for(let z=-15.3;z<15.5;z+=.72)box(s*23.65,.013,z,.38,.025,.32,colors.amber,2,.45);
    // Low edge rails leave the loading end open.
    for(let z=-15;z<=15;z+=3){
      box(s*23.8,.55,z,.08,1.1,.08,colors.edge,2);
      box(s*23.8,.12,z,.3,.18,.3,colors.dark,2);
    }
    beam([s*23.8,1.05,-15],[s*23.8,1.05,15],.07,colors.edge,2);
    beam([s*23.8,.5,-15],[s*23.8,.5,15],.045,colors.steel,2);
  }
  for(let z=-12;z<15;z+=4)for(const x of [-2.2,2.2]){
    box(x,.008,z,.075,.018,1.5,rgb('#b9a56b'),2);
  }
  for(const x of [-10,10])for(let z=-14;z<15;z+=2)
    box(x,.009,z,.055,.018,.8,rgb('#a9a173'),2);
  // Painted directional chevrons.
  for(const z of [-8,2,10])for(const x of [-8,6]){
    box(x-.19,.013,z,.08,.02,.65,colors.amber,2,-.6);
    box(x+.19,.013,z,.08,.02,.65,colors.amber,2,.6);
  }
  container(-16,-8,7,3.4,colors.teal,2);
  container(16,-8,7,3.4,colors.rust,3);
  container(-17,2,6,3.1,colors.navy,1);
  container(17,3,6,3.1,colors.teal,2);
  crate(-5,-3,2.1,2.1,1.55);
  crate(-7.2,-3,1.8,2.1,1.1);
  crate(7,-3,2.4,2.2,1.7);
  crate(-12,8,2.8,2.4,1.6);
  crate(12,9,2.8,2.4,1.6);
  // Waist-high cargo barriers.
  for(const [x,z] of [[-4,5],[5,5]]){
    solid(x,z,2.6,.55);box(x,.48,z,2.6,.96,.55,colors.steel,2);
    box(x,.97,z,2.7,.1,.62,colors.edge,2);
    for(let i=-2;i<=2;i++)box(x+i*.48,.62,z+.285,.22,.13,.035,colors.amber,4);
  }
  // Vault facade and luminous core enclosure at the far end of the pier.
  const vaultStart=vertices.length;
  solid(0,-97,7,3);
  box(0,1.9,-13,7,3.8,3,colors.steel,2);
  box(0,3.87,-13,7.35,.2,3.25,colors.edge,2);
  box(0,1.8,-11.43,3.8,3.3,.16,colors.black,2);
  box(0,1.8,-11.31,3.35,2.95,.1,colors.dark,2);
  for(const x of [-1.6,1.6]){
    box(x,1.8,-11.2,.09,2.7,.08,colors.cyan,4);
    box(x*1.7,1.9,-11.36,.3,3.1,.15,colors.edge,2);
  }
  box(0,3.25,-11.2,3.3,.08,.08,colors.cyan,4);
  box(0,1.8,-11.18,.09,2.8,.08,colors.edge,2);
  box(0,1.9,-11.1,.42,.42,.12,colors.cyan,4,PI/4);
  for(let i=-3;i<=3;i++)box(i*.32,3.55,-11.43,.16,.12,.08,colors.amber,4);
  for(let i=vaultStart+2;i<vertices.length;i+=10)vertices[i]-=84;
  // Floodlit gantry frames the central loading lane.
  for(const x of [-9,9]){
    solid(x,-10,.35,.4);
    box(x,2.7,-10, .25,5.4,.3,colors.steel,2);
    box(x,.16,-10,.65,.32,.75,colors.dark,2);
    box(x,2.8,-9.82,.09,3.8,.06,colors.cyan,4);
    beam([x,4.2,-10],[x-Math.sign(x)*1.3,5.4,-10],.16,colors.edge,2);
  }
  box(0,5.45,-10,18.4,.32,.42,colors.steel,2);
  box(0,5.27,-9.77,17.5,.055,.05,colors.cyan,4);
  for(let x=-8;x<8;x+=1.2)beam([x,5.5,-10],[x+1,6.05,-10],.075,colors.edge,2);
  box(0,6.05,-10,18.2,.12,.23,colors.edge,2);
  const glyphs={
    H:['10001','10001','10001','11111','10001','10001','10001'],
    '0':['01110','10001','10011','10101','11001','10001','01110'],
    '7':['11111','00001','00010','00100','01000','01000','01000'],
    '-':['00000','00000','00000','11111','00000','00000','00000']
  };
  box(0,5.83,-9.69,2.9,.82,.12,colors.dark,2);
  for(const [i,ch] of [...'H-07'].entries())for(let y=0;y<7;y++)for(let x=0;x<5;x++){
    if(glyphs[ch][y][x]==='1')box(-1.09+i*.57+x*.087,6.09-y*.087,-9.61,.07,.07,.035,colors.cyan,4);
  }
  for(const [x,z,col] of [[-19,-8,colors.cyan],[19,-8,colors.amber],[-19,9,colors.amber],[19,9,colors.blue],[0,-100,colors.cyan],[0,15,colors.blue]])
    lamp(x,z,col);
  function stackedContainer(x,z,w,d,col,id){
    container(x,z,w,d,col,id);
    const start=vertices.length;
    container(x,z,w,d,col,id);
    solids.pop();
    for(let i=start+1;i<vertices.length;i+=10)vertices[i]+=3.23;
  }
  const bayCenters=[-22,-38,-54,-70,-86,-102];
  for(const [i,z] of bayCenters.entries()){
    if(i%3===1)warehouse(-17,z,colors.cyan);
    else {
      container(-17,z,6.5,3.3,[colors.teal,colors.navy,colors.rust][i%3],1+i%3);
      if(i%2===1)stackedContainer(-17,z,6.5,3.3,colors.teal,2);
    }
    if(i%3===2)warehouse(17,z,colors.amber);
    else if(i%2===0)stackedContainer(17,z,6.5,3.3,colors.rust,2);
    else container(17,z,6.5,3.3,colors.navy,3);
    const side=i%2===0?-1:1;
    crate(side*5.5,z+1.2,2.2,2.2,1.5+(i%3)*.12);
    crate(side*7.7,z+1.2,1.8,2.2,1.05);
    crate(-side*6.5,z-4,2.1,1.8,1.45);
    lamp(-19,z,colors.cyan);lamp(19,z,colors.amber);
    // Overhead service pipes and their supports along the cargo edges.
    for(const x of [-21.3,21.3]){
      beam([x,.15,z-6],[x,1.2,z-6],.13,colors.edge,2);
      beam([x,1.15,z-7.8],[x,1.15,z+7.8],.16,colors.steel,2);
      beam([x,1.43,z-7.8],[x,1.43,z+7.8],.08,colors.edge,2);
    }
    // Recessed drainage grates and bolted access plates.
    for(const x of [-13.1,13.1]){
      box(x,.009,z+4.8,1.0,.025,2.8,colors.dark,2);
      for(let k=0;k<12;k++)box(x,.027,z+3.5+k*.23,.84,.025,.065,colors.edge,2);
    }
    for(const x of [-3,3]){
      box(x,.012,z-5.8,.8,.025,1.2,colors.steel,2);
      for(const dx of [-.31,.31])for(const dz of [-.48,.48])
        box(x+dx,.03,z-5.8+dz,.075,.03,.075,colors.edge,2);
    }
    if(i<5){
      const gz=z-8;
      for(const x of [-10,10]){
        solid(x,gz,.42,.48);
        box(x,3,gz,.34,6,.4,colors.steel,2);
        box(x,2.8,gz+.23,.08,3.8,.05,colors.cyan,4);
        beam([x,4.7,gz],[x-Math.sign(x)*1.6,6,gz],.16,colors.edge,2);
      }
      box(0,6,gz,20.5,.35,.5,colors.steel,2);
      box(0,5.8,gz+.26,19.5,.055,.045,colors.cyan,4);
      box(0,5.75,gz,1.4,.12,.38,colors.cyan,4);
      for(let x=-9;x<9;x+=1.5)beam([x,6.2,gz],[x+1.3,6.8,gz],.09,colors.edge,2);
      box(0,6.8,gz,20,.12,.24,colors.edge,2);
    }
  }
  // Suspended utility cables follow a shallow sag between the gantries.
  for(const x of [-8.6,8.6]){
    for(let z=-10;z> -94;z-=16){
      for(let j=0;j<8;j++){
        const a=j/8,b=(j+1)/8;
        beam([x,6.35-Math.sin(a*PI)*.65,z-a*16],
             [x,6.35-Math.sin(b*PI)*.65,z-b*16],.032,colors.dark,2);
      }
    }
  }
  // Mooring bollards, cables, and perimeter beacons.
  for(const x of [-22.8,22.8])for(let z=-14;z<=14;z+=4){
    tube(x,.18,z,.19,.17,.36,colors.dark,2);
    tube(x,.38,z,.25,.25,.09,colors.edge,2);
    box(x,.45,z,.12,.05,.12,colors.amber,4);
  }
  function crane(x,z,side){
    const c=rgb('#465963');
    for(const dx of [-1.2,1.2])for(const dz of [-1.1,1.1]){
      beam([x+dx,0,z+dz],[x+dx*.55,7.5,z+dz*.55],.24,c,2);
    }
    for(let y=1;y<7;y+=1.5){
      beam([x-1,y,z+1],[x+1,y+1.5,z+1],.1,colors.edge,2);
      beam([x+1,y,z+1],[x-1,y+1.5,z+1],.1,colors.edge,2);
    }
    box(x,7.6,z,2.2,.5,2.2,c,2);
    box(x,8.3,z,1.7,1.2,1.6,colors.dark,2);
    box(x,8.5,z+.82,1.35,.45,.05,colors.amber,4);
    beam([x,8,z],[x+side*7,10,z],.24,c,2);
    beam([x,9.5,z],[x+side*7,10,z],.15,colors.edge,2);
    for(let i=0;i<6;i++)beam([x+side*i,8+i*.28,z],[x+side*(i+1),9.5+i*.08,z],.09,c,2);
    beam([x+side*6.7,10,z],[x+side*6.7,4.8,z],.035,colors.dark,2);
    box(x+side*6.7,4.7,z,.4,.35,.4,colors.amber,4);
  }
  crane(-22,-14,1);crane(22,-14,-1);
  crane(-22,-46,1);crane(22,-78,-1);
  // Distant industrial skyline and windows across the water.
  for(let x=-65;x<65;x+=3+rand()*3){
    const z=-145-rand()*14,height=5+rand()*18,w=3+rand()*5;
    box(x,height/2-1,z,w,height,3+rand()*3,colors.dark,2);
    for(let y=1;y<height-1;y+=1.1)for(let k=-1;k<=1;k++){
      if(rand()>.53)box(x+k*w*.25,y,z+2.55,.22,.19,.035,rand()>.4?colors.amber:colors.blue,4);
    }
    if(height>9){tube(x,height-.5,z,.06,.06,1.2,colors.edge,2);box(x,height+.13,z,.16,.16,.16,colors.red,4);}
  }
  orb(-27,43,-173,9,rgb('#7897a8'),5);
  // Extraction boat and boarding ramp at the seaward end of the pier.
  box(0,-.24,-108.5,2.1,.32,4,colors.edge,2);
  for(let z=-106.7;z> -110.4;z-=.26)box(0,-.06,z,1.9,.05,.055,colors.dark,2);
  box(0,-.45,-113,6,.7,3,colors.dark,2);
  box(0,-.04,-113,5.5,.16,2.7,colors.steel,2);
  box(-.7,.55,-113,2,1.1,1.8,colors.dark,2);
  box(-.7,.72,-112.08,1.6,.43,.05,colors.cyan,4);
  for(const x of [-2.5,2.5])box(x,.2,-113,.2,.12,2.2,colors.cyan,4);
  const staticBuffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);
  const staticData=new Float32Array(vertices);
  gl.bufferData(gl.ARRAY_BUFFER,staticData,gl.STATIC_DRAW);
  const staticCount=staticData.length/10;
  vertices=[];
  // Static directional shadow map. The colour texture stores packed depth,
  // which also works on WebGL 1 devices without a depth-texture extension.
  const shadowProgram=program(`
    attribute vec3 aPos;uniform mat4 uLightVP;
    void main(){gl_Position=uLightVP*vec4(aPos,1.0);}
  `,`
    precision highp float;
    void main(){
      vec4 d=fract(gl_FragCoord.z*vec4(1.0,256.0,65536.0,16777216.0));
      d-=d.yzww*vec4(1.0/256.0,1.0/256.0,1.0/256.0,0.0);
      gl_FragColor=d;
    }
  `);
  function ortho(l,r,b,t,n,f){
    return [2/(r-l),0,0,0,0,2/(t-b),0,0,0,0,-2/(f-n),0,
      -(r+l)/(r-l),-(t+b)/(t-b),-(f+n)/(f-n),1];
  }
  const lightView=viewMatrix([-60,110,18],norm([60,-110,-64]));
  const bounds=[[Infinity,-Infinity],[Infinity,-Infinity],[Infinity,-Infinity]];
  for(const x of [-30,30])for(const y of [-2,14])for(const z of [-116,22]){
    const p=[x,y,z,1];
    for(let r=0;r<3;r++){
      let v=0;for(let c=0;c<4;c++)v+=lightView[c*4+r]*p[c];
      bounds[r][0]=Math.min(bounds[r][0],v);bounds[r][1]=Math.max(bounds[r][1],v);
    }
  }
  const lightVP=matrixMul(ortho(bounds[0][0]-2,bounds[0][1]+2,bounds[1][0]-2,bounds[1][1]+2,
    Math.max(.1,-bounds[2][1]-12),-bounds[2][0]+12),lightView);
  let shadowTexture=null,shadowSize=1,shadowEnabled=false;
  function buildShadows(requested){
    if(shadowTexture)gl.deleteTexture(shadowTexture);
    const max=Math.min(Number(gl.getParameter(gl.MAX_TEXTURE_SIZE))||1024,
      Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE))||1024);
    shadowSize=Math.min(requested,max);
    shadowTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,shadowTexture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,shadowSize,shadowSize,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    const fb=gl.createFramebuffer(),depth=gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,shadowTexture,0);
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,shadowSize,shadowSize);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
    shadowEnabled=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    if(shadowEnabled){
      gl.viewport(0,0,shadowSize,shadowSize);gl.enable(gl.DEPTH_TEST);gl.disable(gl.DITHER);
      gl.clearColor(1,1,1,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.useProgram(shadowProgram);
      gl.uniformMatrix4fv(gl.getUniformLocation(shadowProgram,'uLightVP'),false,lightVP);
      const pos=gl.getAttribLocation(shadowProgram,'aPos');
      gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos,3,gl.FLOAT,false,40,0);gl.drawArrays(gl.TRIANGLES,0,staticCount);
      gl.disableVertexAttribArray(pos);gl.enable(gl.DITHER);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.deleteFramebuffer(fb);gl.deleteRenderbuffer(depth);
    if(!shadowEnabled&&requested>2048){buildShadows(2048);quality.value='high';}
    else if(!shadowEnabled){
      shadowSize=1;gl.bindTexture(gl.TEXTURE_2D,shadowTexture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
      quality.title='Shadow mapping is unavailable on this device.';
    }
  }
  const quality=document.getElementById('quality');
  buildShadows(quality.value==='high'?2048:4096);
  quality.addEventListener('change',()=>buildShadows(quality.value==='high'?2048:4096));
  function orb(x,y,z,r,col,mat=0){
    const p=(a,b)=>[x+r*cos(a)*cos(b),y+r*sin(b),z+r*sin(a)*cos(b)];
    for(let j=0;j<5;j++)for(let i=0;i<8;i++){
      const a=i*TAU/8,A=(i+1)*TAU/8,b=-PI/2+j*PI/5,B=-PI/2+(j+1)*PI/5;
      face([p(a,b),p(A,b),p(A,B),p(a,B)],col,mat);
    }
  }
  function robot(g,t){
    const a=g.yaw,ca=cos(a),sa=sin(a),bob=g.stun>0?0:sin(t*5+g.id)*.025;
    const P=(x,y,z)=>[g.x+x*ca-z*sa,y+bob,g.z+x*sa+z*ca];
    const B=(x,y,z,w,h,d,c,m=2,rot=0)=>{const p=P(x,y,z);box(...p,w,h,d,c,m,rot-a);};
    const L=(p,q,w,c,m=2)=>beam(P(...p),P(...q),w,c,m);
    const step=sin(t*4+g.id)*.13;
    for(const s of [-1,1]){
      B(s*.23,.09,s*step,.27,.18,.45,colors.dark);
      L([s*.23,.17,s*step],[s*.22,.61,-s*step],.15,colors.edge);
      B(s*.22,.61,-s*step,.21,.2,.2,colors.steel);
      L([s*.22,.65,-s*step],[s*.2,1.02,0],.19,colors.dark);
    }
    B(0,1.06,0,.57,.24,.37,colors.dark);
    B(0,1.38,0,.72,.52,.43,colors.steel);
    B(0,1.4,.23,.55,.32,.07,colors.dark);
    B(0,1.44,.275,.39,.055,.025,g.stun>0?colors.cyan:colors.red,4);
    for(const s of [-1,1])B(s*.29,1.38,.25,.06,.25,.06,colors.edge);
    B(0,1.43,-.23,.56,.32,.06,colors.edge);
    B(0,1.43,-.27,.34,.10,.035,g.stun>0?colors.cyan:colors.red,4);
    B(0,1.72,0,.25,.15,.25,colors.dark);
    B(0,1.86,-.03,.47,.25,.4,colors.steel);
    B(0,1.88,-.24,.34,.09,.045,g.stun>0?colors.cyan:colors.red,4);
    for(const s of [-1,1]){
      B(s*.46,1.52,0,.22,.26,.37,colors.edge);
      L([s*.47,1.42,0],[s*.55,1.12,-.08],.15,colors.dark);
      B(s*.55,1.10,-.12,.19,.22,.25,colors.steel);
    }
    if(g.charge>0){
      const p=P(0,1.87,-.3);
      orb(...p,.07+g.charge*.11,colors.red,4);
    }
  }
  const routes=[
    [[0,-1],[3.5,-1],[3.5,-8],[-3.5,-8]],
    [[-10,1],[-10,-6],[-11,-11],[-11,5]],
    [[10,0],[11,-7],[11,-10],[10,5]]
  ];
  for(const [i,z] of bayCenters.entries()){
    const center=i===5?-92:z;
    routes.push([[-1.8,center+2],[1.8,center+2],[1.8,center-2],[-1.8,center-2]]);
    const side=i%2===0?1:-1;
    routes.push([[side*10.8,z+5],[side*10.8,z-5],[side*12,z-5],[side*12,z+5]]);
  }
  const player={x:0,z:12,yaw:0,pitch:-.035};
  let guards=[],bolts=[],fx=[],keys=new Set(),playing=false,captured=false,elapsed=0;
  let cooldown=0,stun=0,shield=0,recoil=0,damage=0,streak=0,streakTime=0,walk=0,moving=false,sprinting=false,sprintBlend=0;
  const clampAngle=a=>Math.atan2(sin(a),cos(a));
  function blocked(x,z,r=.28){
    if(x-r<-23.4||x+r>23.4||z-r<-107.4||z+r>15.4)return true;
    return solids.some(o=>{
      const X=clamp(x,o.x-o.w/2,o.x+o.w/2),Z=clamp(z,o.z-o.d/2,o.z+o.d/2);
      return (X-x)**2+(Z-z)**2<r*r;
    });
  }
  function lineClear(x,z,X,Z){
    const n=Math.ceil(Math.hypot(X-x,Z-z)/.25);
    for(let i=1;i<n;i++)if(blocked(x+(X-x)*i/n,z+(Z-z)*i/n,.04))return false;
    return true;
  }
  function reset(){
    Object.assign(player,{x:0,z:12,yaw:0,pitch:-.035});
    guards=routes.map((r,id)=>({x:r[0][0],z:r[0][1],yaw:id===0?PI:0,route:r,next:1,id,stun:0,charge:0,delay:1.1,alert:false}));
    bolts=[];fx=[];keys.clear();cooldown=stun=shield=recoil=damage=streak=streakTime=walk=sprintBlend=0;moving=sprinting=false;
  }
  function particles(x,y,z,col,count=12){
    for(let i=0;i<count;i++){
      const a=rand()*TAU,v=rand()*2.5+.5;
      fx.push({p:[x,y,z],v:[cos(a)*v,(rand()-.2)*v,sin(a)*v],life:.25+rand()*.45,col});
    }
  }
  function direction(){return [sin(player.yaw)*cos(player.pitch),sin(player.pitch),-cos(player.yaw)*cos(player.pitch)];}
  function fire(){
    if(!playing||cooldown>0||stun>0)return;
    cooldown=.23;recoil=1;
    const d=direction();
    bolts.push({p:add([player.x,1.55,player.z],mul(d,.45)),d,speed:33,life:1.5,enemy:false});
  }
  function update(dt){
    cooldown=Math.max(0,cooldown-dt);stun=Math.max(0,stun-dt);shield=Math.max(0,shield-dt);
    recoil=Math.max(0,recoil-dt*5);damage=Math.max(0,damage-dt*1.5);
    streakTime=Math.max(0,streakTime-dt);if(!streakTime)streak=0;
    const f=(keys.has('KeyW')?1:0)-(keys.has('KeyS')?1:0);
    const s=(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0);
    sprinting=keys.has('ShiftLeft')||keys.has('ShiftRight');
    sprinting=sprinting&&f>0&&stun<=0;
    sprintBlend+=((sprinting?1:0)-sprintBlend)*Math.min(1,dt*8);
    const len=Math.hypot(f,s)||1, speed=(sprinting?8.5:4.8)*dt/len;
    const dx=(sin(player.yaw)*f+cos(player.yaw)*s)*speed;
    const dz=(-cos(player.yaw)*f+sin(player.yaw)*s)*speed;
    const ox=player.x,oz=player.z;
    if(stun<=0){if(!blocked(player.x+dx,player.z))player.x+=dx;if(!blocked(player.x,player.z+dz))player.z+=dz;}
    moving=Math.hypot(player.x-ox,player.z-oz)>.0001;if(moving)walk+=dt*(sprinting?14:10);
    if(keys.has('Mouse0'))fire();
    for(const g of guards){
      g.delay=Math.max(0,g.delay-dt);
      if(g.stun>0){g.stun=Math.max(0,g.stun-dt);g.alert=false;g.charge=0;continue;}
      const X=player.x-g.x,Z=player.z-g.z,dist=Math.hypot(X,Z),bearing=Math.atan2(X,-Z);
      g.alert=dist<15&&(dist<3||Math.abs(clampAngle(bearing-g.yaw))<.72)&&lineClear(g.x,g.z,player.x,player.z);
      if(g.alert){
        g.yaw=bearing;
        if(g.delay<=0){g.charge+=dt;if(g.charge>1.05){
          const p=[g.x,1.55,g.z],target=[player.x,1.5,player.z],d=norm(sub(target,p));
          bolts.push({p:add(p,mul(d,.55)),d,speed:8,life:2.5,enemy:true});
          g.charge=0;g.delay=2.2;
        }}
      }else{
        g.charge=Math.max(0,g.charge-dt*2);
        const target=g.route[g.next],X=target[0]-g.x,Z=target[1]-g.z,d=Math.hypot(X,Z);
        if(d<.12)g.next=(g.next+1)%g.route.length;
        else {g.yaw=Math.atan2(X,-Z);const v=Math.min(d,1.15*dt);
          if(!blocked(g.x+X/d*v,g.z+Z/d*v,.34)){g.x+=X/d*v;g.z+=Z/d*v;}
          else g.next=(g.next+1)%g.route.length;
        }
      }
    }
    for(const b of bolts){
      const n=Math.max(1,Math.ceil(b.speed*dt/.13));
      for(let j=0;j<n&&b.life>0;j++){
        b.p=add(b.p,mul(b.d,b.speed*dt/n));b.life-=dt/n;
        if(b.p[1]<0||b.p[1]>5||blocked(b.p[0],b.p[2],.03)){
          particles(...b.p,b.enemy?colors.red:colors.cyan,5);b.life=0;break;
        }
        if(b.enemy){
          if(shield<=0&&Math.hypot(b.p[0]-player.x,b.p[2]-player.z)<.36&&b.p[1]>.3&&b.p[1]<1.95){
            stun=.65;shield=2;damage=1;streak=0;streakTime=0;particles(...b.p,colors.red,18);b.life=0;
          }
        }else{
          const g=guards.find(g=>g.stun<=0&&Math.hypot(b.p[0]-g.x,b.p[2]-g.z)<.48&&b.p[1]>.1&&b.p[1]<2.05);
          if(g){g.stun=5;g.charge=0;g.alert=false;streak++;streakTime=5;particles(g.x,1.35,g.z,colors.cyan,22);b.life=0;}
        }
      }
    }
    bolts=bolts.filter(b=>b.life>0);
    for(const p of fx){p.life-=dt;p.p=add(p.p,mul(p.v,dt));p.v[1]-=dt*3;}
    fx=fx.filter(p=>p.life>0);
  }
  const dynamicBuffer=gl.createBuffer();
  const attributes={};
  for(const name of ['aPos','aNormal','aColor','aMat'])attributes[name]=gl.getAttribLocation(scene,name);
  const uVP=gl.getUniformLocation(scene,'uVP'),uEye=gl.getUniformLocation(scene,'uEye'),uTime=gl.getUniformLocation(scene,'uTime');
  const uLightVP=gl.getUniformLocation(scene,'uLightVP'),uShadow=gl.getUniformLocation(scene,'uShadow');
  const uShadowTexel=gl.getUniformLocation(scene,'uShadowTexel'),uShadowEnabled=gl.getUniformLocation(scene,'uShadowEnabled');
  const skyPoint=gl.getAttribLocation(sky,'aPoint'),skyLook=gl.getUniformLocation(sky,'uLook');
  function perspective(fov,aspect,near,far){
    const f=1/Math.tan(fov/2),nf=1/(near-far);
    return [f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*nf,-1, 0,0,2*far*near*nf,0];
  }
  function viewMatrix(eye,dir){
    const z=norm(mul(dir,-1)),x=norm(cross([0,1,0],z)),y=cross(z,x);
    return [x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];
  }
  function matrixMul(a,b){
    const out=new Float32Array(16);
    for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)out[c*4+r]+=a[k*4+r]*b[c*4+k];
    return out;
  }
  function bindScene(buffer){
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    for(const [name,size,offset] of [['aPos',3,0],['aNormal',3,12],['aColor',3,24],['aMat',1,36]]){
      const loc=attributes[name];if(loc<0)continue;
      gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,40,offset);
    }
  }
  let projection=null,viewEye=[0,1.64,12];
  function drawWorld(t){
    const yaw=player.yaw+(!playing?sin(t*.12)*.045:0);
    const pitch=player.pitch;
    const dir=[sin(yaw)*cos(pitch),sin(pitch),-cos(yaw)*cos(pitch)];
    const bob=playing&&moving?sin(walk)*.036:0;
    const eye=[player.x,1.64+bob,player.z];
    const vp=matrixMul(perspective((68+sprintBlend*5)*PI/180,world.width/world.height,.08,260),viewMatrix(eye,dir));
    projection=vp;viewEye=eye;
    gl.viewport(0,0,world.width,world.height);
    gl.clearColor(.035,.065,.10,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);gl.useProgram(sky);
    gl.bindBuffer(gl.ARRAY_BUFFER,skyBuf);gl.enableVertexAttribArray(skyPoint);
    gl.vertexAttribPointer(skyPoint,2,gl.FLOAT,false,0,0);
    gl.uniform2f(skyLook,sin(yaw),pitch);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.disableVertexAttribArray(skyPoint);
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.useProgram(scene);
    gl.uniformMatrix4fv(uVP,false,vp);gl.uniform3fv(uEye,eye);gl.uniform1f(uTime,t);
    gl.uniformMatrix4fv(uLightVP,false,lightVP);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,shadowTexture);
    gl.uniform1i(uShadow,0);gl.uniform1f(uShadowTexel,1/shadowSize);gl.uniform1f(uShadowEnabled,shadowEnabled?1:0);
    bindScene(staticBuffer);gl.drawArrays(gl.TRIANGLES,0,staticCount);
    vertices=[];
    for(const g of guards){
      if(Math.hypot(g.x-player.x,g.z-player.z)>45)continue;
      face([[g.x-.55,.032,g.z-.4],[g.x-.55,.032,g.z+.5],[g.x+.55,.032,g.z+.5],[g.x+.55,.032,g.z-.4]],rgb('#283c46'),2);
      robot(g,t);
      if(g.alert&&g.charge>.3){
        const start=[g.x+sin(g.yaw)*.3,1.88,g.z-cos(g.yaw)*.3];
        const end=[player.x,1.5,player.z];
        beam(start,end,.012,colors.red,4);
      }
    }
    for(const b of bolts){
      const col=b.enemy?colors.red:colors.cyan;
      orb(...b.p,b.enemy?.12:.10,col,4);
      beam(sub(b.p,mul(b.d,.48)),b.p,.055,col,4);
    }
    for(const p of fx)orb(...p.p,.035,p.col,4);
    if(vertices.length){
      gl.bindBuffer(gl.ARRAY_BUFFER,dynamicBuffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.DYNAMIC_DRAW);
      bindScene(dynamicBuffer);gl.drawArrays(gl.TRIANGLES,0,vertices.length/10);
    }
  }
  function resize(){
    const b=world.getBoundingClientRect(),dpr=quality.value==='ultra'?
      Math.min((window.devicePixelRatio||1)*1.25,2):Math.min(window.devicePixelRatio||1,1.5);
    const w=Math.max(1,Math.round(b.width*dpr)),H=Math.max(1,Math.round(b.height*dpr));
    if(world.width!==w||world.height!==H){world.width=w;world.height=H;hud.width=w;hud.height=H;}
  }
  function polygon(points,fill,stroke,width=1){
    h.beginPath();points.forEach(([x,y],i)=>i?h.lineTo(x,y):h.moveTo(x,y));h.closePath();
    if(fill){h.fillStyle=fill;h.fill();}if(stroke){h.strokeStyle=stroke;h.lineWidth=width;h.stroke();}
  }
  function line(x,y,X,Y,c,w=1){h.beginPath();h.moveTo(x,y);h.lineTo(X,Y);h.strokeStyle=c;h.lineWidth=w;h.stroke();}
  function ring(x,y,r,c,w=1){h.beginPath();h.arc(x,y,r,0,TAU);h.strokeStyle=c;h.lineWidth=w;h.stroke();}
  function text(s,x,y,c='#a8d8d6',size=13,align='left'){
    h.font=`700 ${size}px Consolas, monospace`;h.textAlign=align;h.fillStyle=c;h.fillText(s,x,y);h.textAlign='left';
  }
  function gradient(x,y,X,Y,stops){
    const g=h.createLinearGradient(x,y,X,Y);for(const [p,c] of stops)g.addColorStop(p,c);return g;
  }
  function visorWeapon(t){
    h.save();
    const sway=playing?(moving?sin(walk*.5)*5:sin(t*1.7)*1.5):0;
    const lift=playing&&moving?Math.abs(sin(walk*.5))*5:0;
    h.translate(sway, lift+recoil*13);
    // Faceted, fictional pulse projector and its gloved grip.
    polygon([[1000,720],[1024,637],[1092,596],[1178,616],[1279,682],[1300,745]],
      gradient(1020,610,1250,735,[[0,'#354651'],[.4,'#152631'],[1,'#09151e']]),'#384c56',2);
    polygon([[1120,631],[1172,604],[1232,631],[1279,684],[1279,720],[1195,720]],
      '#23333d','#51616a',2);
    for(let i=0;i<5;i++)line(1172+i*15,642+i*6,1159+i*15,664+i*7,'#40515a',4);
    polygon([[806,464],[871,450],[1052,510],[1185,589],[1180,649],[1084,692],[913,606],[804,522]],
      gradient(805,450,1140,680,[[0,'#708790'],[.19,'#344c5a'],[.46,'#1d3342'],[.72,'#101e2a'],[1,'#354650']]),'#607987',2);
    polygon([[806,464],[871,450],[1052,510],[1098,549],[1015,555],[864,505]],
      gradient(840,450,1000,560,[[0,'#81949b'],[.4,'#456473'],[1,'#293e4b']]),'#738b95',1.5);
    polygon([[865,508],[1015,558],[1098,549],[1185,589],[1180,649],[1084,692],[914,606]],
      gradient(900,500,1110,680,[[0,'#324d59'],[.4,'#172b39'],[1,'#101e29']]),'#3c5562',2);
    polygon([[923,534],[1003,562],[1027,594],[960,575]],'#0d202a','#4a6470',2);
    for(let i=0;i<5;i++){
      const x=931+i*14,y=540+i*5;
      polygon([[x,y],[x+7,y+2],[x+15,y+23],[x+8,y+20]],
        gradient(x,y,x+10,y+22,[[0,'#b4fff0'],[.35,'#4cdec6'],[1,'#196f72']]),'#65d8c9',1);
    }
    polygon([[1050,577],[1104,567],[1156,594],[1149,619],[1097,641],[1053,614]],'#111f29','#53717b',2);
    polygon([[1064,586],[1101,579],[1138,596],[1135,608],[1099,623],[1066,605]],
      gradient(1060,580,1130,620,[[0,'#184b52'],[.5,'#176965'],[1,'#102b36']]),'#50bba9',1.5);
    text('ER / 07',1077,602,'#9affdf',12);
    // Projector aperture and luminous rim.
    polygon([[806,464],[836,475],[848,500],[836,527],[805,519],[794,496]],'#182b37','#81949d',2);
    polygon([[807,475],[829,482],[837,500],[829,515],[807,511],[800,495]],'#0a3037','#61f6db',2);
    polygon([[809,482],[825,488],[830,499],[823,507],[808,503],[805,494]],'#6fffe2');
    line(861,460,1007,510,'#a6b7bb',2);line(865,506,1010,555,'#66818a',2);
    for(const [x,y] of [[881,514],[909,525],[1043,568],[1163,611],[1088,670]]){
      ring(x,y,4,'#657a84',2);line(x-2,y,x+2,y,'#14252d',1);
    }
    if(recoil>.3){
      const g=h.createRadialGradient(803,496,1,803,496,90*recoil);
      g.addColorStop(0,'#d8fff1cc');g.addColorStop(.25,'#65ffe780');g.addColorStop(1,'#53ffe000');
      h.fillStyle=g;h.fillRect(710,405,186,186);
    }
    h.restore();
  }
  const drops=Array.from({length:160},()=>({x:rand()*1400,y:rand()*800,v:160+rand()*260}));
  function minimap(){
    const x=1046,y=48,w=206,H=137,scale=w/50;
    h.fillStyle='#071721dd';h.fillRect(x-8,y-23,w+16,H+49);
    text('LOCAL RADAR',x,y-8,'#7cebd7',12);
    h.strokeStyle='#52727e';h.lineWidth=1;h.strokeRect(x,y,w,H);
    const centerZ=clamp(player.z,-91,0);
    const mx=X=>x+(X+25)*scale,mz=Z=>y+H/2+(Z-centerZ)*H/33.2;
    h.save();h.beginPath();h.rect(x,y,w,H);h.clip();
    h.fillStyle='#243c48';h.fillRect(mx(-24),mz(-108),48*scale,124*H/33.2);
    for(const o of solids){
      h.fillStyle='#66808a';h.fillRect(mx(o.x-o.w/2),mz(o.z-o.d/2),o.w*scale,o.d*H/33.2);
    }
    for(const g of guards){h.fillStyle=g.stun>0?'#5bedd1':'#ff7057';h.beginPath();h.arc(mx(g.x),mz(g.z),3.2,0,TAU);h.fill();}
    h.save();h.translate(mx(player.x),mz(player.z));h.rotate(player.yaw);
    polygon([[0,-7],[5,5],[0,3],[-5,5]],'#91ffe4');h.restore();
    h.restore();
    text(`VAULT  ${Math.round(Math.hypot(player.x,player.z+97))} M`,x,y+H+17,'#a8c4ca',11);
  }
  function compass(){
    const degrees=((player.yaw*180/PI)%360+360)%360;
    h.fillStyle='#07141c90';h.fillRect(490,17,300,36);
    for(let i=-5;i<=5;i++){
      const deg=(Math.round(degrees/10)*10+i*10+360)%360;
      const offset=clampAngle((deg-degrees)*PI/180)*180/PI;
      const x=640+offset*4.3;
      if(x<496||x>784)continue;
      line(x,39,x, i%3===0?46:43,'#86a9b6',1);
      if(deg%90===0)text(['N','E','S','W'][deg/90],x,34,'#b9dbd9',12,'center');
    }
    polygon([[635,49],[645,49],[640,55]],'#6cf6d9');
  }
  function project(p){
    if(!projection)return null;
    const m=projection,v=[...p,1],q=[0,0,0,0];
    for(let r=0;r<4;r++)for(let c=0;c<4;c++)q[r]+=m[c*4+r]*v[c];
    if(q[3]<.1)return null;
    const x=q[0]/q[3],y=q[1]/q[3];
    if(Math.abs(x)>1.15||Math.abs(y)>1.15)return null;
    return [640+x*640,360-y*360,q[3]];
  }
  function lightBloom(){
    const sources=[
      [-18.15,4.18,-8,'#58eaff'],[18.15,4.18,-8,'#ff9a45'],
      [-18.15,4.18,9,'#ff9a45'],[18.15,4.18,9,'#60b7ff'],
      [0,4.18,-100,'#66ffdc'],[0,5.45,-9.6,'#66ffdc'],
      [0,1.8,-95.05,'#66ffdc']
    ];
    for(const z of bayCenters){
      sources.push([-18.15,4.18,z,'#58eaff'],[18.15,4.18,z,'#ff9a45']);
    }
    for(const g of guards){
      const col=g.stun>0?'#66ffdc':'#ff4932';
      sources.push([g.x+sin(g.yaw)*.28,1.88,g.z-cos(g.yaw)*.28,col]);
    }
    h.save();h.globalCompositeOperation='screen';
    for(const [x,y,z,col] of sources){
      const p=project([x,y,z]);if(!p)continue;
      // Keep glows off lights hidden behind cargo.
      let visible=true;
      for(let i=1;i<20;i++){
        const t=i/20,X=viewEye[0]+(x-viewEye[0])*t,Z=viewEye[2]+(z-viewEye[2])*t,Y=viewEye[1]+(y-viewEye[1])*t;
        if(Y<3.2&&solids.some(o=>Math.abs(X-o.x)<o.w/2&&Math.abs(Z-o.z)<o.d/2)){visible=false;break;}
      }
      if(!visible)continue;
      const [X,Y,d]=p,r=clamp(160/d,7,65);
      const g=h.createRadialGradient(X,Y,0,X,Y,r);
      g.addColorStop(0,col+'88');g.addColorStop(.2,col+'40');g.addColorStop(1,col+'00');
      h.fillStyle=g;h.fillRect(X-r,Y-r,r*2,r*2);
      h.globalAlpha=.25;line(X-r*1.4,Y,X+r*1.4,Y,col,1);h.globalAlpha=1;
    }
    h.restore();
  }
  function drawHud(t){
    h.setTransform(hud.width/1280,0,0,hud.height/720,0,0);h.clearRect(0,0,1280,720);
    lightBloom();
    // Lens vignette and rain streaks stay independent of the 3D camera.
    const vignette=h.createRadialGradient(640,345,210,640,345,790);
    vignette.addColorStop(0,'#02091200');vignette.addColorStop(1,'#020912a0');
    h.fillStyle=vignette;h.fillRect(0,0,1280,720);
    for(const r of drops){
      const y=(r.y+t*r.v)%800-40,x=((r.x-t*r.v*.17)%1400+1400)%1400-60;
      line(x,y,x-3-r.v*.009,y+8+r.v*.035,'#b5d7e526',.8);
    }
    if(damage>0){h.fillStyle=`rgba(255,65,33,${damage*.15})`;h.fillRect(0,0,1280,720);}
    visorWeapon(t);
    if(!playing)return;
    compass();minimap();
    // Minimal visor brackets and aiming reticle.
    const c=stun>0?'#ff8363':'#a9ffe8';
    line(626,360,635,360,c,1.6);line(645,360,654,360,c,1.6);
    line(640,346,640,355,c,1.6);line(640,365,640,374,c,1.6);ring(640,360,2,c,1);
    text('ECHO RAID / VISOR',25,34,'#83cfc9',12);
    const sector=player.z> -16?'FREIGHT APRON':player.z> -34?'CARGO YARD':player.z> -66?'TRANSFER YARD':player.z> -90?'INNER HARBOUR':'VAULT APPROACH';
    text(sector,25,53,'#8da7b4',11);
    h.fillStyle='#071721bb';h.fillRect(20,621,215,77);
    text(stun>0?'OPERATOR STUNNED':shield>0?'RECOVERING':'OPERATOR ACTIVE',32,641,stun>0?'#ff8c71':'#78efd2',12);
    for(let i=0;i<8;i++){h.fillStyle=i<Math.ceil((shield>0?shield/2:1)*8)?'#67e6c8':'#304654';h.fillRect(32+i*23,652,18,5);}
    text(`STUN STREAK  ${streak}`,32,681,'#a4bdc7',12);
    if(stun>0)text('SYSTEM INTERRUPTED',640,406,'#ff9b75',16,'center');
    else if(guards.some(g=>g.alert&&g.charge>.35))text('PATROL TRACKING',640,401,'#ff9274',13,'center');
  }
  function pause(){
    if(!playing)return;
    playing=false;keys.clear();intro.hidden=false;deploy.firstChild.textContent='Resume patrol ';
    session.textContent='PAUSED';
  }
  function enter(){
    playing=true;intro.hidden=true;session.textContent='IN FIELD';
    world.focus();
    if(world.requestPointerLock){
      try{const result=world.requestPointerLock();if(result&&result.catch)result.catch(()=>{});}catch(e){}
    }
  }
  world.tabIndex=0;
  deploy.addEventListener('click',enter);
  document.addEventListener('pointerlockchange',()=>{
    const locked=document.pointerLockElement===world;
    if(captured&&!locked)pause();
    captured=locked;
  });
  document.addEventListener('mousemove',e=>{
    if(!playing)return;
    if(document.pointerLockElement===world||e.target===world){
      player.yaw=clampAngle(player.yaw+e.movementX*.0022);
      player.pitch=clamp(player.pitch-e.movementY*.0022,-1.25,1.25);
    }
  });
  world.addEventListener('mousedown',e=>{if(playing&&e.button===0){keys.add('Mouse0');fire();}});
  window.addEventListener('mouseup',()=>keys.delete('Mouse0'));
  window.addEventListener('keydown',e=>{
    if(!playing)return;
    if(['KeyW','KeyA','KeyS','KeyD','KeyR','ShiftLeft','ShiftRight','Escape'].includes(e.code)){
      e.preventDefault();
      if(e.code==='KeyR'&&!e.repeat)reset();
      else if(e.code==='Escape'){if(document.pointerLockElement===world)document.exitPointerLock();pause();}
      else keys.add(e.code);
    }
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));
  window.addEventListener('blur',()=>{if(playing){if(document.pointerLockElement===world)document.exitPointerLock();pause();}});
  world.addEventListener('webglcontextlost',e=>{e.preventDefault();pause();document.getElementById('error').hidden=false;});
  let previous=0,ambientTime=0;
  function frame(ms){
    const dt=previous?Math.min(.04,(ms-previous)/1000):0;previous=ms;ambientTime+=dt;
    resize();if(playing)update(dt);
    drawWorld(ambientTime);drawHud(ambientTime);requestAnimationFrame(frame);
  }
  reset();requestAnimationFrame(frame);
})();
