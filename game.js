(() => {
  'use strict';
  const world=document.getElementById('world'), hud=document.getElementById('hud');
  const h= hud.getContext('2d'), intro=document.getElementById('intro');
  const deploy=document.getElementById('deploy'), session=document.getElementById('session');
  const continueButton=document.getElementById('continue');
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
  const dayLengthSeconds=480;
  let worldMinutes=21*60;
  const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  function skyState(minutes){
    const angle=(minutes/60-6)*PI/12;
    const sun=norm([cos(angle),sin(angle),sin(angle)*0.38]);
    const daylight=smooth(-.12,.14,sun[1]);
    const twilight=1-smooth(.02,.32,Math.abs(sun[1]));
    return {sun,daylight,twilight};
  }
  function clockText(minutes){
    const m=Math.floor(minutes)%1440;
    return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
  }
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
    uniform mat4 uVP; uniform mat4 uLightVP; uniform mat4 uReflectionVP;
    varying vec3 vPos; varying vec3 vNormal; varying vec3 vColor; varying float vMat; varying vec4 vShadow; varying vec4 vRef;
    void main(){vPos=aPos;vNormal=aNormal;vColor=aColor;vMat=aMat;
      vShadow=uLightVP*vec4(aPos,1.0);vRef=uReflectionVP*vec4(aPos,1.0);gl_Position=uVP*vec4(aPos,1.0);}
  `,`
    precision highp float;
    varying vec3 vPos; varying vec3 vNormal; varying vec3 vColor; varying float vMat; varying vec4 vShadow; varying vec4 vRef;
    uniform vec3 uEye; uniform float uTime;
    uniform vec3 uSunDir; uniform float uDaylight; uniform float uTwilight;
    uniform sampler2D uShadow; uniform float uShadowTexel; uniform float uShadowEnabled;
    uniform sampler2D uSurface; uniform sampler2D uDetail; uniform sampler2D uReflection;
    uniform sampler2D uMetalSurface; uniform sampler2D uMetalDetail;
    uniform float uReflectionPass; uniform float uReflectionReady;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}
    float unpackDepth(vec4 d){return dot(d,vec4(1.0,1.0/256.0,1.0/65536.0,1.0/16777216.0));}
    vec4 surfaceAt(vec2 uv){
      if(vMat>1.5&&vMat<2.5)return texture2D(uMetalSurface,uv);
      return texture2D(uSurface,uv);
    }
    vec4 detailAt(vec2 uv){
      if(vMat>1.5&&vMat<2.5)return texture2D(uMetalDetail,uv);
      return texture2D(uDetail,uv);
    }
    float visibility(vec3 n){
      if(uShadowEnabled<0.5)return 1.0;
      vec3 p=vShadow.xyz/vShadow.w*0.5+0.5;
      if(p.x<=0.0||p.x>=1.0||p.y<=0.0||p.y>=1.0||p.z<=0.0||p.z>=1.0)return 1.0;
      vec3 keyDir=uDaylight>0.5?uSunDir:-uSunDir;
      float bias=0.00035+0.0009*(1.0-max(dot(n,keyDir),0.0));
      float sum=0.0;
      for(int x=0;x<2;x++)for(int y=0;y<2;y++){
        float d=unpackDepth(texture2D(uShadow,p.xy+(vec2(float(x),float(y))-0.5)*1.6*uShadowTexel));
        sum+=p.z-bias<=d?1.0:0.0;
      }
      return sum/4.0;
    }
    float roughness=0.5; float metallic=0.0; vec3 materialColor=vec3(0.5);
    void light(inout vec3 diffuse,inout vec3 spec,vec3 pos,vec3 col,vec3 n,vec3 view,float power){
      vec3 d=pos-vPos;float d2=dot(d,d);
      if(d2>400.0)return;
      vec3 l=d*inversesqrt(max(d2,0.0001));
      float att=power/(1.0+d2*0.22)*(1.0-smoothstep(256.0,400.0,d2))*(1.0-uDaylight*0.88);
      float nl=max(dot(n,l),0.0),nv=max(dot(n,view),0.001);
      vec3 halfV=normalize(l+view);
      float nh=max(dot(n,halfV),0.0),vh=max(dot(view,halfV),0.0);
      float a=max(roughness*roughness,0.025),a2=a*a;
      float den=nh*nh*(a2-1.0)+1.0;
      float D=a2/(3.14159*den*den);
      float k=(roughness+1.0)*(roughness+1.0)/8.0;
      float G=(nl/(nl*(1.0-k)+k))*(nv/(nv*(1.0-k)+k));
      vec3 F0=mix(vec3(0.04),materialColor,metallic);
      vec3 F=F0+(1.0-F0)*pow(1.0-vh,5.0);
      diffuse+=col*nl*att*(1.0-metallic*0.75);
      spec+=col*(D*G/(4.0*nv+0.001))*att*F;
    }
    vec3 atmosphere(vec3 color){
      float dist=length(vPos-uEye);
      if(uReflectionPass>0.5){
        float trans=exp(-dist*0.009);
        vec3 haze=mix(vec3(0.045,0.095,0.14),vec3(0.36,0.53,0.63),uDaylight);
        return mix(haze,color,trans);
      }
      vec3 ray=(vPos-uEye)/max(dist,0.001);
      float optical=0.0;vec3 scatter=vec3(0.0);
      vec3 lamp=vec3(-21.0,8.0,-12.0);
      vec3 beam=normalize(vec3(0.8+sin(uTime*0.31)*0.35,-0.34,0.5+cos(uTime*0.31)*0.48));
      for(int i=0;i<4;i++){
        float t=(float(i)+0.5)*0.25;
        vec3 p=mix(uEye,vPos,t);
        float layer=exp(-max(p.y,0.0)*0.22);
        float wisps=0.68+0.32*texture2D(uSurface,p.xz*0.018+vec2(uTime*0.002,0.0)).a;
        float density=(0.0035+0.012*layer)*wisps*dist*0.25;
        vec3 delta=p-lamp;
        float cone=smoothstep(0.965,0.994,dot(normalize(delta),beam))/(1.0+dot(delta,delta)*0.008);
        float bay=clamp(floor((-p.z-22.0)/16.0+0.5),0.0,5.0);
        float lampZ=-22.0-bay*16.0;
        vec3 cool=p-vec3(-18.15,4.2,lampZ),warm=p-vec3(18.15,4.2,lampZ);
        vec3 tint=mix(vec3(0.045,0.095,0.14),vec3(0.36,0.53,0.63),uDaylight);
        tint+=vec3(0.18,0.075,0.025)*uTwilight;
        tint+=vec3(0.13,0.42,0.49)*cone*(1.0-uDaylight);
        tint+=vec3(0.06,0.32,0.42)/(1.0+dot(cool,cool)*0.3);
        tint+=vec3(0.45,0.20,0.055)/(1.0+dot(warm,warm)*0.3);
        scatter+=exp(-optical)*(1.0-exp(-density))*tint;
        optical+=density;
      }
      return color*exp(-optical)+scatter;
    }
    void main(){
      if(uReflectionPass>0.5&&vPos.y<0.035)discard;
      vec3 n=normalize(vNormal),view=normalize(uEye-vPos),base=vColor;
      float wet=0.22;
      if(vMat<3.5){
        vec3 an=abs(n);vec2 uv;vec3 tangent;vec3 bitangent;
        if(an.y>an.x&&an.y>an.z){uv=vPos.xz;tangent=vec3(1,0,0);bitangent=vec3(0,0,1);}
        else if(an.x>an.z){uv=vPos.zy;tangent=vec3(0,0,1);bitangent=vec3(0,1,0);}
        else{uv=vPos.xy;tangent=vec3(1,0,0);bitangent=vec3(0,1,0);}
        vec4 surface=surfaceAt(uv*0.32);
        vec4 detail=detailAt(uv*0.32);
        base*=mix(vec3(0.68),surface.rgb*1.5,0.65);
        roughness=clamp(surface.a,0.12,0.95);
        metallic=vMat>1.5&&vMat<2.5?detail.b*0.8:0.05;
        vec2 slope=detail.rg*2.0-1.0;
        n=normalize(n+(tangent*slope.x+bitangent*slope.y)*0.45);
      }
      if(vMat>0.5&&vMat<1.5){
        vec2 p=vPos.xz;float grain=surfaceAt(p*0.32).a*0.20+noise(p*1.7)*0.08;
        vec2 tile=abs(fract(p/2.0+0.5)-0.5);
        float seam=max(smoothstep(0.484,0.498,tile.x),smoothstep(0.484,0.498,tile.y));
        base*=0.78+grain;base*=1.0-seam*0.60;
        float puddle=smoothstep(0.32,0.72,noise(p*0.42)*0.65+noise(p*1.3)*0.35);
        wet=0.42+puddle*2.8;
        roughness=mix(0.48,0.13,puddle);
        base*=1.0-puddle*0.13;
        float scratches=detailAt(p*0.32).b;
        base*=0.96+scratches*0.07;
        vec2 cell=floor(p*1.8);vec2 q=fract(p*1.8)-0.5;
        float phase=fract(uTime*0.75+hash(cell));
        float ring=(1.0-smoothstep(0.012,0.045,abs(length(q)-phase*0.42)))*(1.0-phase);
        base+=ring*0.065;
      }else if(vMat>2.5&&vMat<3.5){
        float wave=sin(vPos.x*2.2+uTime*0.7+sin(vPos.z*1.4))+cos(vPos.z*3.1-uTime*0.6);
        n=normalize(vec3(wave*0.09,1.0,sin(vPos.z*4.0+uTime)*0.13));wet=2.2;roughness=0.16;
        base*=0.8+noise(vPos.xz*1.3)*0.3;
      }else if(vMat>1.5&&vMat<2.5){
        vec2 metalUV=vec2(vPos.x+vPos.z,vPos.y);
        float grain=surfaceAt(metalUV*0.32).a;
        float streak=noise(vec2(metalUV.x*8.0,metalUV.y*0.65));
        float wear=(1.0-smoothstep(0.05,0.85,vPos.y))*smoothstep(0.48,0.82,streak);
        base*=0.87+grain*0.12+streak*0.08;
        base=mix(base,base*vec3(1.16,0.72,0.48),wear*0.45);
        wet=0.36+grain*0.35+streak*0.35;
      }
      if(vMat>3.5){gl_FragColor=vec4(atmosphere(base*mix(1.35,0.78,uDaylight)),1.0);return;}
      if(uReflectionPass>0.5){
        vec3 ambient=mix(vec3(0.34,0.46,0.57),vec3(0.62,0.69,0.74),uDaylight);
        vec3 lit=base*(ambient+0.22*max(dot(n,uSunDir),0.0)*uDaylight);
        vec3 a=vec3(-19.0,4.0,-8.0)-vPos,b=vec3(19.0,4.0,-8.0)-vPos;
        lit+=base*vec3(0.12,0.85,1.0)/(1.0+dot(a,a)*0.08);
        lit+=base*vec3(1.0,0.48,0.15)/(1.0+dot(b,b)*0.08);
        gl_FragColor=vec4(atmosphere(lit),1.0);return;
      }
      materialColor=base;
      float sun=visibility(n);
      vec3 ambient=mix(vec3(0.23,0.33,0.43),vec3(0.58,0.65,0.72),uDaylight);
      vec3 key=mix(vec3(0.78,0.76,0.65),vec3(0.95,0.48,0.20),uTwilight);
      vec3 daylight=key*max(dot(n,uSunDir),0.0)*max(uSunDir.y,0.08)*uDaylight;
      vec3 moonlight=vec3(0.22,0.32,0.42)*max(dot(n,-uSunDir),0.0)*(1.0-uDaylight);
      vec3 diffuse=ambient+sun*(daylight+moonlight);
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
      diffuse+=vec3(0.35,0.65,0.75)*spot*max(dot(n,-ray),0.0)*1.3*(1.0-uDaylight);
      float fresnel=pow(1.0-max(dot(n,view),0.0),4.0);
      vec3 color=base*diffuse+spec;
      color+=vec3(0.015,0.025,0.032)*fresnel*min(wet,2.0);
      if(vMat>0.5&&vMat<1.5&&uReflectionPass<0.5&&uReflectionReady>0.5&&vRef.w>0.0){
        vec2 uv=vRef.xy/vRef.w*0.5+0.5;
        uv+=n.xz*0.018;
        float inside=step(0.0,uv.x)*step(uv.x,1.0)*step(0.0,uv.y)*step(uv.y,1.0);
        vec3 reflection=texture2D(uReflection,clamp(uv,0.001,0.999)).rgb;
        float strength=(0.10+0.55*fresnel)*(1.0-roughness)*inside;
        color=mix(color,reflection,strength);
      }
      color=atmosphere(color);
      color=color/(vec3(1.0)+color*0.45);
      color=pow(max(color,vec3(0.0)),vec3(0.88));
      gl_FragColor=vec4(color,1.0);
    }
  `);
  const sky=program(`
    attribute vec2 aPoint; varying vec2 vUV;
    void main(){vUV=aPoint*0.5+0.5;gl_Position=vec4(aPoint,0.999,1.0);}
  `,`
    precision highp float; varying vec2 vUV;
    uniform vec3 uDir; uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uSun;
    uniform float uDay; uniform float uTwilight; uniform float uAspect; uniform float uTan; uniform float uTime;
    float hash(vec2 p){return fract(sin(dot(p,vec2(43.1,79.7)))*4375.13);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.0),f.x),f.y);}
    void main(){
      vec2 ndc=vUV*2.0-1.0;
      vec3 ray=normalize(uDir+uRight*ndc.x*uTan*uAspect+uUp*ndc.y*uTan);
      float elevation=max(ray.y,0.0);
      vec3 horizon=mix(vec3(0.045,0.095,0.14),vec3(0.36,0.53,0.63),uDay);
      horizon+=vec3(0.28,0.10,0.035)*uTwilight;
      vec3 zenith=mix(vec3(0.009,0.023,0.047),vec3(0.095,0.27,0.48),uDay);
      vec3 c=mix(horizon,zenith,smoothstep(0.0,0.85,elevation));
      float sunDot=dot(ray,uSun),moonDot=dot(ray,-uSun);
      c+=vec3(1.0,0.48,0.15)*pow(max(sunDot,0.0),32.0)*0.35*smoothstep(-0.08,0.05,uSun.y);
      c+=vec3(1.0,0.79,0.43)*smoothstep(0.99965,0.99985,sunDot)*smoothstep(-0.08,0.05,uSun.y);
      c+=vec3(0.38,0.49,0.59)*smoothstep(0.9993,0.9996,moonDot)*(1.0-uDay);
      vec2 starUV=vec2(atan(ray.x,-ray.z),asin(clamp(ray.y,-1.0,1.0)))*360.0;
      float star=hash(floor(starUV));
      float point=1.0-smoothstep(0.08,0.36,length(fract(starUV)-0.5));
      c+=vec3(0.6,0.7,0.8)*step(0.997,star)*point*(1.0-uDay)*smoothstep(0.05,0.35,elevation);
      vec2 p=ray.xz/max(ray.y+0.22,0.18)*2.0+vec2(uTime*0.006,0.0);
      float cloud=noise(p)*0.65+noise(p*2.1)*0.35;
      c=mix(c,mix(horizon,vec3(0.63,0.69,0.72),uDay),smoothstep(0.5,0.9,cloud)*0.38*smoothstep(0.02,0.3,elevation));
      gl_FragColor=vec4(c,1.0);}
  `);
  const skyBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,skyBuf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);

  // Tileable material maps. RGB/alpha store albedo and roughness, while the
  // second map stores tangent-space slopes and metallic coverage.
  function makeSurfaceMaps(metal=false){
    const size=256,heights=new Float32Array(size*size);
    const albedo=new Uint8Array(size*size*4),detail=new Uint8Array(size*size*4);
    const hash=(x,y)=>{let n=Math.imul(x+37,374761393)^Math.imul(y+91,668265263);
      n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;};
    function noiseTile(x,y,frequency){
      const X=x*frequency,Y=y*frequency,ix=Math.floor(X),iy=Math.floor(Y);
      let a=X-ix,b=Y-iy;a=a*a*(3-2*a);b=b*b*(3-2*b);
      const H=(u,v)=>hash((u+frequency)%frequency,(v+frequency)%frequency);
      return (H(ix,iy)*(1-a)+H(ix+1,iy)*a)*(1-b)+(H(ix,iy+1)*(1-a)+H(ix+1,iy+1)*a)*b;
    }
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const u=x/size,v=y/size,coarse=noiseTile(u,v,4),grain=noiseTile(u,v,64);
      const mid=noiseTile(u,v,16),fine=hash(x,y);
      const scratch=Math.pow(Math.max(0,Math.sin((u*(metal?113:71)+mid*.12)*TAU)),32)*noiseTile(u,v,8);
      const corrosion=metal?clamp((coarse*.65+mid*.35-.57)*3.5,0,1):0;
      const i=y*size+x,k=i*4;
      heights[i]=coarse*.35+mid*.25+grain*.18+fine*.035-scratch*.09;
      const value=clamp(0.38+coarse*.21+mid*.12+grain*.10-scratch*.11,0,1);
      albedo[k]=value*255;albedo[k+1]=value*(1-corrosion*.34)*255;albedo[k+2]=value*(1-corrosion*.57)*255;
      albedo[k+3]=clamp(.32+coarse*.32+grain*.12-scratch*.16+corrosion*.3,0,1)*255;
      detail[k+2]=clamp(.45+mid*.45-scratch*.2-corrosion*.6,0,1)*255;detail[k+3]=255;
    }
    const H=(x,y)=>heights[((y+size)%size)*size+(x+size)%size];
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const k=(y*size+x)*4;
      detail[k]=clamp(.5+(H(x-1,y)-H(x+1,y))*1.8,0,1)*255;
      detail[k+1]=clamp(.5+(H(x,y-1)-H(x,y+1))*1.8,0,1)*255;
    }
    function upload(data){
      const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);
      gl.generateMipmap(gl.TEXTURE_2D);return tex;
    }
    return [upload(albedo),upload(detail)];
  }
  const [surfaceMap,detailMap]=makeSurfaceMaps();
  const [metalMap,metalDetailMap]=makeSurfaceMaps(true);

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
  box(0,-1.25,0,1400,.25,1400,rgb('#17465b'),3);
  box(0,-.67,0,48.5,1.2,32.5,colors.dark,2);
  box(0,-.08,0,48,.16,32,rgb('#637580'),1);
  // The working pier continues through the freight yards to the vault.
  box(0,-.67,-62,48.5,1.2,92,colors.dark,2);
  box(0,-.08,-62,48,.16,92,rgb('#637580'),1);
  for(const s of [-1,1]){
    box(s*24,.04,-62,.18,.12,92,colors.edge,2);
    for(let z=-16.4;z> -108;z-=.72)
      box(s*23.65,.013,z,.38,.025,.32,colors.amber,2,.45);
    const gateZ=s<0?-30:-78;
    for(let z=-18;z>=-107;z-=3){
      if(Math.abs(z-gateZ)<4.5)continue;
      box(s*23.8,.55,z,.08,1.1,.08,colors.edge,2);
      box(s*23.8,.12,z,.3,.18,.3,colors.dark,2);
    }
    for(const [a,b] of [[-16,gateZ+4], [gateZ-4,-108]]){
      beam([s*23.8,1.05,a],[s*23.8,1.05,b],.07,colors.edge,2);
      beam([s*23.8,.5,a],[s*23.8,.5,b],.045,colors.steel,2);
    }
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
  const segments=['abcdef','bc','abged','abgcd','fgbc','afgcd','afgecd','abc','abcdefg','abfgcd'];
  const segmentRects={
    a:[0,-1, .72,.12],b:[.39,-.5,.12,.86],c:[.39,.5,.12,.86],
    d:[0,1,.72,.12],e:[-.39,.5,.12,.86],f:[-.39,-.5,.12,.86],g:[0,0,.72,.12]
  };
  function deckNumber(label,x,z){
    const paint=rgb('#a7a98d');
    for(let i=0;i<label.length;i++)for(const seg of segments[Number(label[i])]){
      const [dx,dz,w,d]=segmentRects[seg];
      box(x+i*1.45+dx,.014,z+dz,w,.016,d,paint,2);
    }
  }
  deckNumber('01',-.73,6.5);
  for(const [i,z] of bayCenters.entries()){
    deckNumber(String(i+2).padStart(2,'0'),-.73,z+5.7);
    if(i%3===1)warehouse(-17,z,colors.cyan);
    else {
      if(i%2===1)stackedContainer(-17,z,6.5,3.3,colors.teal,2);
      else container(-17,z,6.5,3.3,[colors.teal,colors.navy,colors.rust][i%3],1+i%3);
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
  // Rubber quay fenders, anchor plates and suspended mooring lines.
  function fender(x,y,z){
    const radius=.46,section=.13;
    const point=(a,b)=>[x+section*sin(b),y+(radius+section*cos(b))*cos(a),
      z+(radius+section*cos(b))*sin(a)];
    for(let i=0;i<16;i++)for(let j=0;j<6;j++){
      const a=i*TAU/16,A=(i+1)*TAU/16,b=j*TAU/6,B=(j+1)*TAU/6;
      face([point(a,b),point(A,b),point(A,B),point(a,B)],rgb('#19242a'),2);
    }
  }
  for(const side of [-1,1])for(let z=12;z> -106;z-=8){
    const x=side*24.32;
    fender(x,-.55,z);
    box(side*23.95,.13,z,.42,.12,.65,colors.steel,2);
    for(const dz of [-.22,.22]){
      tube(side*23.95,.21,z+dz,.055,.055,.055,colors.edge,2,6);
      beam([side*24,.15,z+dz],[x,-.23,z+dz],.035,colors.dark,2);
    }
    if(z> -98){
      for(let i=0;i<8;i++){
        const a=i/8,b=(i+1)/8;
        beam([side*22.8,.43-.24*sin(a*PI),z-8*a],
             [side*22.8,.43-.24*sin(b*PI),z-8*b],.055,rgb('#75674e'),2);
      }
    }
  }
  // Expansion joints and inset fasteners along the central deck.
  for(let z=12;z> -106;z-=8){
    for(const x of [-9,-3,3,9]){
      box(x,.009,z,.52,.018,.34,colors.dark,2);
      for(const dx of [-.18,.18])for(const dz of [-.10,.10])
        tube(x+dx,.022,z+dz,.035,.035,.022,colors.edge,2,6);
    }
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
    const z=-250-rand()*14,height=5+rand()*18,w=3+rand()*5;
    box(x,height/2-1,z,w,height,3+rand()*3,colors.dark,2);
    for(let y=1;y<height-1;y+=1.1)for(let k=-1;k<=1;k++){
      if(rand()>.53)box(x+k*w*.25,y,z+2.55,.22,.19,.035,rand()>.4?colors.amber:colors.blue,4);
    }
    if(height>9){tube(x,height-.5,z,.06,.06,1.2,colors.edge,2);box(x,height+.13,z,.16,.16,.16,colors.red,4);}
  }
  // Extraction boat and boarding ramp at the seaward end of the pier.
  box(0,-.24,-108.5,2.1,.32,4,colors.edge,2);
  for(let z=-106.7;z> -110.4;z-=.26)box(0,-.06,z,1.9,.05,.055,colors.dark,2);
  box(0,-.45,-113,6,.7,3,colors.dark,2);
  box(0,-.04,-113,5.5,.16,2.7,colors.steel,2);
  box(-.7,.55,-113,2,1.1,1.8,colors.dark,2);
  box(-.7,.72,-112.08,1.6,.43,.05,colors.cyan,4);
  for(const x of [-2.5,2.5])box(x,.2,-113,.2,.12,2.2,colors.cyan,4);
  function terrainFace(points,col){
    face(points,col,0);
    for(let j=vertices.length-60;j<vertices.length;j+=10){
      const x=vertices[j],z=vertices[j+2],e=.5;
      const n=norm([HarbourWorld.terrain(x-e,z)-HarbourWorld.terrain(x+e,z),2*e,
        HarbourWorld.terrain(x,z-e)-HarbourWorld.terrain(x,z+e)]);
      vertices[j+3]=n[0];vertices[j+4]=n[1];vertices[j+5]=n[2];
    }
  }
  HarbourWorld.generate({face,terrainFace,box,tube,beam,solid,colors,rgb});
  const solidGrid=new Map(),cellSize=12;
  for(const o of solids){
    for(let x=Math.floor((o.x-o.w/2-1)/cellSize);x<=Math.floor((o.x+o.w/2+1)/cellSize);x++)
      for(let z=Math.floor((o.z-o.d/2-1)/cellSize);z<=Math.floor((o.z+o.d/2+1)/cellSize);z++){
        const key=x+','+z;if(!solidGrid.has(key))solidGrid.set(key,[]);
        solidGrid.get(key).push(o);
      }
  }
  // Group triangles spatially so the renderer can skip off-screen dock sections.
  const chunksByCell=new Map();
  for(let i=0;i<vertices.length;i+=30){
    const x=(vertices[i]+vertices[i+10]+vertices[i+20])/3;
    const z=(vertices[i+2]+vertices[i+12]+vertices[i+22])/3;
    const local=Math.abs(x)<30&&z>=-120&&z<=20;
    const key=local?`dock:${Math.floor(x/18)},${Math.floor(z/16)}`:
      `region:${Math.floor(x/40)},${Math.floor(z/40)}`;
    let chunk=chunksByCell.get(key);
    if(!chunk){chunk={data:[],min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};chunksByCell.set(key,chunk);}
    for(let j=0;j<30;j++)chunk.data.push(vertices[i+j]);
    for(let j=0;j<3;j++)for(let k=0;k<3;k++){
      const v=vertices[i+j*10+k];chunk.min[k]=Math.min(chunk.min[k],v);chunk.max[k]=Math.max(chunk.max[k],v);
    }
  }
  const chunks=[];let vertexOffset=0;vertices=[];
  for(const chunk of chunksByCell.values()){
    const count=chunk.data.length/10;
    const range={min:chunk.min,max:chunk.max,start:vertexOffset,count};
    for(const value of chunk.data)vertices.push(value);
    vertexOffset+=count;
    range.lowStart=vertexOffset;
    for(let i=0;i<chunk.data.length;i+=30){
      const d=chunk.data;
      const ax=d[i+10]-d[i],ay=d[i+11]-d[i+1],az=d[i+12]-d[i+2];
      const bx=d[i+20]-d[i],by=d[i+21]-d[i+1],bz=d[i+22]-d[i+2];
      const area2=(ay*bz-az*by)**2+(az*bx-ax*bz)**2+(ax*by-ay*bx)**2;
      if(d[i+9]>=4||area2>0.0013){
        for(let k=0;k<30;k++)vertices.push(d[i+k]);
        vertexOffset+=3;
      }
    }
    range.lowCount=vertexOffset-range.lowStart;chunks.push(range);
  }
  chunksByCell.clear();
  function inFrustum(chunk,m){
    for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
      let distance=m[15]+sign*m[12+axis];
      for(let k=0;k<3;k++){
        const n=m[k*4+3]+sign*m[k*4+axis];
        distance+=n*(n>=0?chunk.max[k]:chunk.min[k]);
      }
      if(distance<0)return false;
    }
    return true;
  }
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
  let lightVP=matrixMul(ortho(bounds[0][0]-2,bounds[0][1]+2,bounds[1][0]-2,bounds[1][1]+2,
    Math.max(.1,-bounds[2][1]-12),-bounds[2][0]+12),lightView);
  let shadowTexture=null,shadowSize=1,shadowEnabled=false,shadowKey='';
  function drawShadowGeometry(){
    gl.viewport(0,0,shadowSize,shadowSize);gl.enable(gl.DEPTH_TEST);gl.disable(gl.DITHER);
    gl.clearColor(1,1,1,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.useProgram(shadowProgram);
    gl.uniformMatrix4fv(gl.getUniformLocation(shadowProgram,'uLightVP'),false,lightVP);
    const pos=gl.getAttribLocation(shadowProgram,'aPos');
    gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos,3,gl.FLOAT,false,40,0);
    for(const chunk of chunks)if(inFrustum(chunk,lightVP))gl.drawArrays(gl.TRIANGLES,chunk.start,chunk.count);
    gl.disableVertexAttribArray(pos);gl.enable(gl.DITHER);
  }
  function updateDirectionalShadow(){
    if(!shadowEnabled)return;
    const slot=Math.floor(worldMinutes/45);
    const inHarbour=Math.abs(player.x)<30&&player.z>=-110&&player.z<=20;
    const cx=inHarbour?0:Math.round(player.x/40)*40,cz=inHarbour?-44:Math.round(player.z/40)*40;
    const key=slot+','+cx+','+cz;
    if(key===shadowKey)return;
    shadowKey=key;
    const s=skyState((slot+.5)*45);
    const dir=s.daylight>0.5?s.sun:mul(s.sun,-1);
    const lightDir=norm([dir[0],Math.max(dir[1],.22),dir[2]]);
    const center=[cx,HarbourWorld.terrain(cx,cz),cz];
    if(Math.abs(cx)<1&&cz===-44)center[1]=0;
    const view=viewMatrix(add(center,mul(lightDir,180)),mul(lightDir,-1));
    lightVP=matrixMul(ortho(-90,90,-90,90,1,360),view);
    const fb=gl.createFramebuffer(),depth=gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,shadowTexture,0);
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,shadowSize,shadowSize);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE)drawShadowGeometry();
    else shadowEnabled=false;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.deleteFramebuffer(fb);gl.deleteRenderbuffer(depth);
  }
  function buildShadows(requested){
    shadowKey='';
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
    if(shadowEnabled)drawShadowGeometry();
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.deleteFramebuffer(fb);gl.deleteRenderbuffer(depth);
    if(!shadowEnabled&&requested>1024){quality.value='high';buildShadows(1024);}
    else if(!shadowEnabled){
      shadowSize=1;gl.bindTexture(gl.TEXTURE_2D,shadowTexture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
      quality.title='Shadow mapping is unavailable on this device.';
    }
  }
  const quality=document.getElementById('quality');
  const shadowResolution=()=>quality.value==='ultra'?2048:1024;
  buildShadows(shadowResolution());
  quality.addEventListener('change',()=>{
    renderScale=1;slowFrames=0;buildShadows(shadowResolution());
    if(targets){Object.values(targets).forEach(freeTarget);targets=null;reflectionVP=null;}
  });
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
  let mission='recover',mapOpen=false,discovery='',discoveryTime=0,waypoint=null;
  const discovered=new Set();
  const saveKey='echo-raid-coastal-v1';
  let saveClock=0,hasEntered=false;
  function readSave(){
    try{
      const s=JSON.parse(localStorage.getItem(saveKey)||'null');
      if(!s||!Number.isFinite(s.x)||!Number.isFinite(s.z)||!Number.isFinite(s.yaw)||
        !Number.isFinite(s.pitch)||!['recover','extract'].includes(s.mission)||blocked(s.x,s.z))return null;
      return s;
    }catch{return null;}
  }
  function saveProgress(){
    if(!hasEntered||mission==='complete')return;
    try{localStorage.setItem(saveKey,JSON.stringify({...player,mission,worldMinutes,discovered:[...discovered],
      waypoint:waypoint?.name||null}));}catch{}
  }
  function clearSave(){try{localStorage.removeItem(saveKey);}catch{}}
  const missionTarget=()=>mission==='recover'?[0,-97]:[0,-106.5];
  const nearInteraction=()=>{
    const [x,z]=missionTarget();
    return Math.hypot(player.x-x,player.z-z)<(mission==='recover'?4.6:2.2);
  };
  const clampAngle=a=>Math.atan2(sin(a),cos(a));
  function blocked(x,z,r=.28){
    if(!HarbourWorld.walkable(x,z,r))return true;
    const nearby=solidGrid.get(Math.floor(x/cellSize)+','+Math.floor(z/cellSize))||[];
    return nearby.some(o=>{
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
    mission='recover';mapOpen=false;waypoint=null;discovery='';discoveryTime=0;discovered.clear();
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
    discoveryTime=Math.max(0,discoveryTime-dt);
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
    for(const district of HarbourWorld.districts){
      if(!discovered.has(district.name)&&Math.hypot(player.x-district.x,player.z-district.z)<18){
        discovered.add(district.name);discovery=district.name;discoveryTime=4;
      }
    }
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
  const sceneUniform=name=>gl.getUniformLocation(scene,name);
  const uRefVP=sceneUniform('uReflectionVP'),uRefPass=sceneUniform('uReflectionPass'),uRefReady=sceneUniform('uReflectionReady');
  const uSurface=sceneUniform('uSurface'),uDetail=sceneUniform('uDetail'),uReflection=sceneUniform('uReflection');
  const skyPoint=gl.getAttribLocation(sky,'aPoint');
  const skyUniforms=Object.fromEntries(['uDir','uRight','uUp','uSun','uDay','uTwilight','uAspect','uTan','uTime']
    .map(n=>[n,gl.getUniformLocation(sky,n)]));
  const timeUniforms=Object.fromEntries(['uSunDir','uDaylight','uTwilight'].map(n=>[n,gl.getUniformLocation(scene,n)]));
  const screenVertex=`attribute vec2 aPoint; varying vec2 vUV;
    void main(){vUV=aPoint*0.5+0.5;gl_Position=vec4(aPoint,0.0,1.0);}`;
  const brightProgram=program(screenVertex,`
    precision mediump float; varying vec2 vUV; uniform sampler2D uImage; uniform vec2 uPixel;
    void main(){
      vec3 c=vec3(0.0);
      for(int x=0;x<2;x++)for(int y=0;y<2;y++){
        vec3 s=texture2D(uImage,vUV+(vec2(float(x),float(y))-0.5)*uPixel*2.0).rgb;
        float l=max(s.r,max(s.g,s.b));
        c+=s*smoothstep(0.62,0.94,l)*0.25;
      }
      gl_FragColor=vec4(c,1.0);
    }`);
  const blurProgram=program(screenVertex,`
    precision mediump float; varying vec2 vUV; uniform sampler2D uImage; uniform vec2 uPixel;
    void main(){
      vec3 c=texture2D(uImage,vUV).rgb*0.227027;
      c+=(texture2D(uImage,vUV+uPixel*1.384615).rgb+texture2D(uImage,vUV-uPixel*1.384615).rgb)*0.316216;
      c+=(texture2D(uImage,vUV+uPixel*3.230769).rgb+texture2D(uImage,vUV-uPixel*3.230769).rgb)*0.070270;
      gl_FragColor=vec4(c,1.0);
    }`);
  const compositeProgram=program(screenVertex,`
    precision mediump float; varying vec2 vUV;
    uniform sampler2D uImage; uniform sampler2D uBloom; uniform vec2 uPixel;
    float luma(vec3 c){return dot(c,vec3(0.299,0.587,0.114));}
    void main(){
      vec3 c=texture2D(uImage,vUV).rgb;
      vec3 n=texture2D(uImage,vUV+vec2(0.0,uPixel.y)).rgb;
      vec3 s=texture2D(uImage,vUV-vec2(0.0,uPixel.y)).rgb;
      vec3 e=texture2D(uImage,vUV+vec2(uPixel.x,0.0)).rgb;
      vec3 w=texture2D(uImage,vUV-vec2(uPixel.x,0.0)).rgb;
      float hi=max(luma(c),max(max(luma(n),luma(s)),max(luma(e),luma(w))));
      float lo=min(luma(c),min(min(luma(n),luma(s)),min(luma(e),luma(w))));
      float edge=smoothstep(0.07,0.25,hi-lo);
      c=mix(c,(n+s+e+w)*0.25,edge*0.30);
      c+=texture2D(uBloom,vUV).rgb*0.48;
      c*=vec3(0.94,1.01,1.055);
      c=mix(vec3(dot(c,vec3(0.2126,0.7152,0.0722))),c,1.08);
      c=(c-0.5)*1.045+0.5;
      float vig=dot(vUV-0.5,vUV-0.5);
      c*=1.0-0.22*vig;
      gl_FragColor=vec4(clamp(c,0.0,1.0),1.0);
    }`);
  function makeTarget(w,h,depth){
    const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    const fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
    let rb=null;
    if(depth){rb=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,rb);
      gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,rb);}
    const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    if(!ok){gl.deleteTexture(texture);gl.deleteFramebuffer(fb);if(rb)gl.deleteRenderbuffer(rb);return null;}
    return {texture,fb,rb,w,h};
  }
  function freeTarget(t){if(t){gl.deleteTexture(t.texture);gl.deleteFramebuffer(t.fb);if(t.rb)gl.deleteRenderbuffer(t.rb);}}
  let targets=null,reflectionVP=null,reflectionFrame=0;
  function ensureTargets(){
    const w=world.width,h=world.height;
    if(targets&&targets.main.w===w&&targets.main.h===h)return;
    if(targets){Object.values(targets).forEach(freeTarget);targets=null;}
    const bw=Math.max(1,Math.floor(w/4)),bh=Math.max(1,Math.floor(h/4));
    const reflectionScale=quality.value==='ultra'?0.5:quality.value==='auto'?0.3:0.4;
    const main=makeTarget(w,h,true),reflection=makeTarget(Math.max(1,Math.floor(w*reflectionScale)),Math.max(1,Math.floor(h*reflectionScale)),true);
    const bloomA=makeTarget(bw,bh,false),bloomB=makeTarget(bw,bh,false);
    if(main&&reflection&&bloomA&&bloomB){targets={main,reflection,bloomA,bloomB};reflectionVP=null;}
    else [main,reflection,bloomA,bloomB].forEach(freeTarget);
  }
  function target(t){
    gl.bindFramebuffer(gl.FRAMEBUFFER,t?t.fb:null);
    gl.viewport(0,0,t?t.w:world.width,t?t.h:world.height);
  }
  function textureAt(unit,tex){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex);}
  function screenPass(prog,out,input,px,py,extra){
    target(out);gl.disable(gl.DEPTH_TEST);gl.useProgram(prog);
    textureAt(0,input);gl.uniform1i(gl.getUniformLocation(prog,'uImage'),0);
    if(px!==undefined)gl.uniform2f(gl.getUniformLocation(prog,'uPixel'),px,py);
    if(extra)extra();
    const loc=gl.getAttribLocation(prog,'aPoint');
    gl.bindBuffer(gl.ARRAY_BUFFER,skyBuf);gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.disableVertexAttribArray(loc);
  }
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
  let renderScale=1,slowFrames=0;
  let lastReflectionYaw=Infinity,lastReflectionPitch=Infinity,reflectionTimeSlot=-1;
  let previousPose={x:player.x,z:player.z,walk};
  function drawWorld(t){
    const skyTime=skyState(worldMinutes);
    updateDirectionalShadow();
    const yaw=player.yaw+(!playing?sin(t*.12)*.045:0);
    const pitch=player.pitch;
    const dir=[sin(yaw)*cos(pitch),sin(pitch),-cos(yaw)*cos(pitch)];
    const renderWalk=previousPose.walk+(walk-previousPose.walk)*interpolation;
    const bob=playing&&moving?sin(renderWalk)*.025:0;
    const eyeX=previousPose.x+(player.x-previousPose.x)*interpolation;
    const eyeZ=previousPose.z+(player.z-previousPose.z)*interpolation;
    const eye=[eyeX,1.64+HarbourWorld.walkHeight(eyeX,eyeZ)+bob,eyeZ];
    const vp=matrixMul(perspective((68+sprintBlend*5)*PI/180,world.width/world.height,.08,260),viewMatrix(eye,dir));
    projection=vp;viewEye=eye;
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
    const dynamicCount=vertices.length/10;
    if(dynamicCount){
      gl.bindBuffer(gl.ARRAY_BUFFER,dynamicBuffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.DYNAMIC_DRAW);
    }
    function renderScene(matrix,camera,lookPitch,reflected){
      gl.clearColor(.035,.065,.10,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);gl.useProgram(sky);
      gl.bindBuffer(gl.ARRAY_BUFFER,skyBuf);gl.enableVertexAttribArray(skyPoint);
      gl.vertexAttribPointer(skyPoint,2,gl.FLOAT,false,0,0);
      const skyDir=reflected?[dir[0],-dir[1],dir[2]]:dir;
      const right=norm(cross(skyDir,[0,1,0])),up=cross(right,skyDir);
      gl.uniform3fv(skyUniforms.uDir,skyDir);gl.uniform3fv(skyUniforms.uRight,right);gl.uniform3fv(skyUniforms.uUp,up);
      gl.uniform3fv(skyUniforms.uSun,skyTime.sun);gl.uniform1f(skyUniforms.uDay,skyTime.daylight);
      gl.uniform1f(skyUniforms.uTwilight,skyTime.twilight);gl.uniform1f(skyUniforms.uTime,t);
      gl.uniform1f(skyUniforms.uAspect,world.width/world.height);
      gl.uniform1f(skyUniforms.uTan,Math.tan((68+sprintBlend*5)*PI/360));
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.disableVertexAttribArray(skyPoint);
      gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.useProgram(scene);
      gl.uniformMatrix4fv(uVP,false,matrix);gl.uniform3fv(uEye,camera);gl.uniform1f(uTime,t);
      gl.uniformMatrix4fv(uLightVP,false,lightVP);
      gl.uniform3fv(timeUniforms.uSunDir,skyTime.sun);gl.uniform1f(timeUniforms.uDaylight,skyTime.daylight);
      gl.uniform1f(timeUniforms.uTwilight,skyTime.twilight);
      gl.uniformMatrix4fv(uRefVP,false,reflectionVP||vp);
      gl.uniform1f(uRefPass,reflected?1:0);gl.uniform1f(uRefReady,targets&&reflectionVP&&!reflected?1:0);
      textureAt(0,shadowTexture);textureAt(1,surfaceMap);textureAt(2,detailMap);
      textureAt(3,targets&&!reflected?targets.reflection.texture:surfaceMap);
      textureAt(4,metalMap);textureAt(5,metalDetailMap);
      gl.uniform1i(uShadow,0);gl.uniform1i(uSurface,1);gl.uniform1i(uDetail,2);gl.uniform1i(uReflection,3);
      gl.uniform1i(sceneUniform('uMetalSurface'),4);gl.uniform1i(sceneUniform('uMetalDetail'),5);
      gl.uniform1f(uShadowTexel,1/shadowSize);gl.uniform1f(uShadowEnabled,shadowEnabled?1:0);
      bindScene(staticBuffer);
      for(const chunk of chunks)if(inFrustum(chunk,matrix)){
        const dx=Math.max(chunk.min[0]-camera[0],0,camera[0]-chunk.max[0]);
        const dz=Math.max(chunk.min[2]-camera[2],0,camera[2]-chunk.max[2]);
        const low=dx*dx+dz*dz>42*42;
        gl.drawArrays(gl.TRIANGLES,low?chunk.lowStart:chunk.start,low?chunk.lowCount:chunk.count);
      }
      if(dynamicCount){bindScene(dynamicBuffer);gl.drawArrays(gl.TRIANGLES,0,dynamicCount);}
    }
    ensureTargets();
    if(!targets){target(null);renderScene(vp,eye,pitch,false);return;}
    const refreshReflection=playing
      ? reflectionFrame++%(quality.value==='ultra'?1:renderScale<0.8?6:4)===0
      : Math.abs(yaw-lastReflectionYaw)>0.02||Math.abs(pitch-lastReflectionPitch)>0.02||reflectionTimeSlot!==Math.floor(worldMinutes/15);
    if(!reflectionVP||refreshReflection){
      lastReflectionYaw=yaw;lastReflectionPitch=pitch;reflectionTimeSlot=Math.floor(worldMinutes/15);
      const mirrorEye=[eye[0],0.07-eye[1],eye[2]],mirrorDir=[dir[0],-dir[1],dir[2]];
      reflectionVP=matrixMul(perspective((68+sprintBlend*5)*PI/180,world.width/world.height,.08,260),viewMatrix(mirrorEye,mirrorDir));
      target(targets.reflection);renderScene(reflectionVP,mirrorEye,-pitch,true);
    }
    target(targets.main);renderScene(vp,eye,pitch,false);
    const {main,bloomA,bloomB}=targets;
    screenPass(brightProgram,bloomA,main.texture,1/main.w,1/main.h);
    screenPass(blurProgram,bloomB,bloomA.texture,1.8/bloomA.w,0);
    screenPass(blurProgram,bloomA,bloomB.texture,0,1.8/bloomA.h);
    screenPass(compositeProgram,null,main.texture,1/main.w,1/main.h,()=>{
      textureAt(1,bloomA.texture);
      gl.uniform1i(gl.getUniformLocation(compositeProgram,'uBloom'),1);
    });
  }
  function resize(){
    const b=world.getBoundingClientRect(),dpr=quality.value==='ultra'?
      Math.min((window.devicePixelRatio||1)*1.15,1.75):Math.min(window.devicePixelRatio||1,1.25)*renderScale;
    const w=Math.max(1,Math.round(b.width*dpr)),H=Math.max(1,Math.round(b.height*dpr));
    if(world.width!==w||world.height!==H){world.width=w;world.height=H;}
    const hudDpr=Math.min(window.devicePixelRatio||1,2);
    const hw=Math.max(1,Math.round(b.width*hudDpr)),hh=Math.max(1,Math.round(b.height*hudDpr));
    if(hud.width!==hw||hud.height!==hh){hud.width=hw;hud.height=hh;}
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
  const drops=Array.from({length:230},()=>({x:rand()*1440,y:rand()*850,depth:rand()}));
  let localMap=null,localMapKey='';
  function minimap(){
    const x=1046,y=48,w=206,H=137,scale=w/50;
    h.fillStyle='#071721dd';h.fillRect(x-8,y-23,w+16,H+49);
    text('LOCAL RADAR',x,y-8,'#7cebd7',12);
    h.strokeStyle='#52727e';h.lineWidth=1;h.strokeRect(x,y,w,H);
    const centerX=Math.round(player.x/2)*2,centerZ=Math.round(player.z/2)*2;
    const mx=X=>x+(X-centerX+25)*scale,mz=Z=>y+H/2+(Z-centerZ)*H/33.2;
    h.save();h.beginPath();h.rect(x,y,w,H);h.clip();
    const key=centerX+','+centerZ;
    if(key!==localMapKey||!localMap){
      localMapKey=key;localMap=document.createElement('canvas');localMap.width=w;localMap.height=H;
      const c=localMap.getContext('2d');
      const X=v=>(v-centerX+25)*scale,Z=v=>(v-centerZ+16.6)*H/33.2;
      c.fillStyle='#142b39';c.fillRect(0,0,w,H);
      for(let a=-26;a<26;a+=2)for(let b=-18;b<18;b+=2){
        const height=HarbourWorld.terrain(centerX+a+1,centerZ+b+1);
        if(height>-.1){c.fillStyle=height>4?'#536657':'#354e49';c.fillRect(X(centerX+a),Z(centerZ+b),2*scale+1,2*H/33.2+1);}
      }
      c.fillStyle='#44717c';c.fillRect(X(-24),Z(-108),48*scale,124*H/33.2);
      c.strokeStyle='#84938a';c.lineWidth=2;
      for(const [a,b,d,e] of HarbourWorld.roads){c.beginPath();c.moveTo(X(a),Z(b));c.lineTo(X(d),Z(e));c.stroke();}
    }
    h.drawImage(localMap,x,y);
    for(const o of solids){
      if(Math.abs(o.x-centerX)>30||Math.abs(o.z-centerZ)>22)continue;
      h.fillStyle='#66808a';h.fillRect(mx(o.x-o.w/2),mz(o.z-o.d/2),o.w*scale,o.d*H/33.2);
    }
    for(const g of guards){h.fillStyle=g.stun>0?'#5bedd1':'#ff7057';h.beginPath();h.arc(mx(g.x),mz(g.z),3.2,0,TAU);h.fill();}
    const [tx,tz]=missionTarget();
    polygon([[mx(tx),mz(tz)-6],[mx(tx)+6,mz(tz)],[mx(tx),mz(tz)+6],[mx(tx)-6,mz(tz)]],
      '#f5c678','#ffdfa0',1);
    h.save();h.translate(mx(player.x),mz(player.z));h.rotate(player.yaw);
    polygon([[0,-7],[5,5],[0,3],[-5,5]],'#91ffe4');h.restore();
    h.restore();
    text(`TARGET  ${Math.round(Math.hypot(player.x-tx,player.z-tz))} M`,x,y+H+17,'#a8c4ca',11);
  }
  function worldMap(){
    h.fillStyle='#07131cf5';h.fillRect(0,0,1280,720);
    text('COASTAL REGION / WORLD MAP',220,65,'#a9ffe8',22);
    text('M  /  CLOSE MAP',1010,65,'#91a7b4',13,'right');
    HarbourWorld.drawMap(h,player);
    text('DISTRICTS',795,120,'#83efd5',15);
    HarbourWorld.districts.forEach((d,i)=>{
      const y=158+i*55;
      h.fillStyle=waypoint===d?'#23453f':'#142530';h.fillRect(790,y-22,285,43);
      text(String(i+1).padStart(2,'0'),803,y+4,'#83efd5',13);
      text(d.name,840,y+4,'#e0ece8',15);
    });
    text('1–6  /  SET WAYPOINT',795,520,'#a9ffe8',13);
    text('0  /  CLEAR WAYPOINT',795,545,'#91a7b4',13);
    text('Follow roads and causeways across the water.',220,652,'#91a7b4',13);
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
  let visibilityKey='',lightVisibility=new Map();
  function lightBloom(){
    const eyeKey=viewEye.map(v=>Math.round(v*2)).join(',');
    if(eyeKey!==visibilityKey){visibilityKey=eyeKey;lightVisibility.clear();}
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
    h.save();h.globalCompositeOperation='screen';h.globalAlpha=1-skyState(worldMinutes).daylight*0.85;
    for(const [x,y,z,col] of sources){
      const p=project([x,y,z]);if(!p)continue;
      // Keep glows off lights hidden behind cargo.
      const key=[x,y,z].map(v=>Math.round(v*2)).join(',');
      let visible=lightVisibility.get(key);
      if(visible===undefined){
        visible=true;
        for(let i=1;i<20;i++){
          const t=i/20,X=viewEye[0]+(x-viewEye[0])*t,Z=viewEye[2]+(z-viewEye[2])*t,Y=viewEye[1]+(y-viewEye[1])*t;
          if(Y<3.2&&solids.some(o=>Math.abs(X-o.x)<o.w/2&&Math.abs(Z-o.z)<o.d/2)){visible=false;break;}
        }
        lightVisibility.set(key,visible);
      }
      if(!visible)continue;
      const [X,Y,d]=p,r=clamp(160/d,7,65);
      const g=h.createRadialGradient(X,Y,0,X,Y,r);
      g.addColorStop(0,col+'88');g.addColorStop(.2,col+'40');g.addColorStop(1,col+'00');
      h.fillStyle=g;h.fillRect(X-r,Y-r,r*2,r*2);
      const alpha=h.globalAlpha;h.globalAlpha=alpha*.25;line(X-r*1.4,Y,X+r*1.4,Y,col,1);h.globalAlpha=alpha;
    }
    h.restore();
  }
  function drawHud(t){
    h.setTransform(hud.width/1280,0,0,hud.height/720,0,0);h.clearRect(0,0,1280,720);
    if(mapOpen){worldMap();return;}
    lightBloom();
    // Lens vignette and rain streaks stay independent of the 3D camera.
    for(let layer=0;layer<3;layer++){
      h.beginPath();
      for(const r of drops){
        if(Math.min(2,Math.floor(r.depth*3))!==layer)continue;
        const speed=150+layer*135;
        const y=(r.y+t*speed)%850-65,x=((r.x-t*speed*.22)%1440+1440)%1440-80;
        h.moveTo(x,y);h.lineTo(x-3-layer*2,y+7+layer*9);
      }
      h.strokeStyle=['#a8c6d31c','#b5d7e52b','#c4e3f03a'][layer];
      h.lineWidth=[.65,.85,1.1][layer];h.stroke();
    }
    if(damage>0){h.fillStyle=`rgba(255,65,33,${damage*.15})`;h.fillRect(0,0,1280,720);}
    visorWeapon(t);
    if(!playing)return;
    compass();minimap();
    text('LOCAL TIME  '+clockText(worldMinutes),1250,25,'#a9ffe8',12,'right');
    // Minimal visor brackets and aiming reticle.
    const c=stun>0?'#ff8363':'#a9ffe8';
    line(626,360,635,360,c,1.6);line(645,360,654,360,c,1.6);
    line(640,346,640,355,c,1.6);line(640,365,640,374,c,1.6);ring(640,360,2,c,1);
    text('ECHO RAID / VISOR',25,34,'#83cfc9',12);
    const district=HarbourWorld.districts.find(d=>Math.abs(player.x-d.x)<d.rx&&Math.abs(player.z-d.z)<d.rz);
    const sector=district?district.name.toUpperCase():'COASTAL REGION';
    text(sector,25,53,'#8da7b4',11);
    const [tx,tz]=missionTarget(),targetDistance=Math.hypot(player.x-tx,player.z-tz);
    h.fillStyle='#071721c9';h.fillRect(20,67,240,48);
    text(mission==='recover'?'01 / RECOVER CORE':'02 / REACH THE BOAT',30,86,'#83efd5',12);
    text(`${Math.round(targetDistance)} M TO TARGET`,30,104,'#a4bdc7',11);
    if(waypoint){
      const distance=Math.hypot(player.x-waypoint.x,player.z-waypoint.z);
      const bearing=clampAngle(Math.atan2(waypoint.x-player.x,player.z-waypoint.z)-player.yaw);
      text(`WAYPOINT  ${Math.round(distance)} M`,25,136,'#f5c678',12);
      text(bearing>0.2?'TURN RIGHT':bearing<-.2?'TURN LEFT':'AHEAD',25,152,'#f5c678',11);
    }
    if(discoveryTime>0){
      h.fillStyle='#071721d9';h.fillRect(430,90,420,55);
      text('LOCATION DISCOVERED',640,110,'#83efd5',12,'center');
      text(discovery.toUpperCase(),640,133,'#e0ece8',17,'center');
    }
    if(nearInteraction()){
      h.fillStyle='#071721e8';h.fillRect(485,460,310,38);
      text(mission==='recover'?'E  /  RECOVER CORE':'E  /  BOARD BOAT',640,484,'#a9ffe8',15,'center');
    }
    h.fillStyle='#071721bb';h.fillRect(20,621,215,77);
    text(stun>0?'OPERATOR STUNNED':shield>0?'RECOVERING':'OPERATOR ACTIVE',32,641,stun>0?'#ff8c71':'#78efd2',12);
    for(let i=0;i<8;i++){h.fillStyle=i<Math.ceil((shield>0?shield/2:1)*8)?'#67e6c8':'#304654';h.fillRect(32+i*23,652,18,5);}
    text(`STUN STREAK  ${streak}`,32,681,'#a4bdc7',12);
    if(stun>0)text('SYSTEM INTERRUPTED',640,406,'#ff9b75',16,'center');
    else if(guards.some(g=>g.alert&&g.charge>.35))text('PATROL TRACKING',640,401,'#ff9274',13,'center');
    if(mapOpen)worldMap();
  }
  function pause(){
    if(!playing)return;
    saveProgress();continueButton.hidden=true;
    playing=false;mapOpen=false;keys.clear();intro.hidden=false;deploy.firstChild.textContent='Resume patrol ';
    session.textContent='PAUSED';
  }
  function enter(){
    if(mission==='complete'){reset();syncPose();restoreIntro();}
    hasEntered=true;continueButton.hidden=true;
    playing=true;intro.hidden=true;session.textContent='IN FIELD';
    world.focus();
    if(world.requestPointerLock){
      try{const result=world.requestPointerLock();if(result&&result.catch)result.catch(()=>{});}catch(e){}
    }
  }
  const introTitle=intro.querySelector('h1'),introCopy=intro.querySelector('p');
  const originalTitle=introTitle.innerHTML,originalCopy=introCopy.textContent;
  function restoreIntro(){
    introTitle.innerHTML=originalTitle;introCopy.textContent=originalCopy;
    deploy.firstChild.textContent='Enter harbour ';
  }
  function interact(){
    if(!playing||!nearInteraction())return;
    if(mission==='recover'){
      mission='extract';session.textContent='CORE RECOVERED';
    }else{
      mission='complete';pause();
      clearSave();
      if(document.pointerLockElement===world)document.exitPointerLock();
      introTitle.innerHTML='MISSION<br><span>COMPLETE</span>';
      introCopy.textContent='Core recovered. Extraction successful.';
      deploy.firstChild.textContent='Play again ';
      session.textContent='EXTRACTED';
    }
  }
  world.tabIndex=0;
  deploy.addEventListener('click',()=>{
    if(!hasEntered)clearSave();
    enter();
  });
  continueButton.addEventListener('click',()=>{
    const s=readSave();if(!s){continueButton.hidden=true;return;}
    reset();Object.assign(player,{x:s.x,z:s.z,yaw:clampAngle(s.yaw),pitch:clamp(s.pitch,-1.25,1.25)});
    mission=s.mission;
    if(Number.isFinite(s.worldMinutes))worldMinutes=((s.worldMinutes%1440)+1440)%1440;
    for(const d of HarbourWorld.districts)if(Array.isArray(s.discovered)&&s.discovered.includes(d.name))discovered.add(d.name);
    waypoint=HarbourWorld.districts.find(d=>d.name===s.waypoint)||null;
    syncPose();enter();
  });
  window.addEventListener('beforeunload',()=>{if(playing)saveProgress();});
  document.addEventListener('pointerlockchange',()=>{
    const locked=document.pointerLockElement===world;
    if(captured&&!locked)pause();
    captured=locked;
  });
  document.addEventListener('mousemove',e=>{
    if(!playing||mapOpen)return;
    if(document.pointerLockElement===world||e.target===world){
      player.yaw=clampAngle(player.yaw+e.movementX*.0022);
      player.pitch=clamp(player.pitch-e.movementY*.0022,-1.25,1.25);
    }
  });
  world.addEventListener('mousedown',e=>{if(playing&&!mapOpen&&e.button===0){keys.add('Mouse0');fire();}});
  window.addEventListener('mouseup',()=>keys.delete('Mouse0'));
  window.addEventListener('keydown',e=>{
    if(!playing)return;
    if(e.code==='KeyM'&&!e.repeat){e.preventDefault();mapOpen=!mapOpen;keys.clear();return;}
    if(mapOpen){
      if(/^Digit[0-6]$/.test(e.code)){
        e.preventDefault();const n=Number(e.code.slice(-1));waypoint=n?HarbourWorld.districts[n-1]:null;return;
      }
      if(e.code!=='Escape')return;
    }
    if(e.code==='KeyE'&&!e.repeat){e.preventDefault();interact();return;}
    if(['KeyW','KeyA','KeyS','KeyD','KeyR','ShiftLeft','ShiftRight','Escape'].includes(e.code)){
      e.preventDefault();
      if(e.code==='KeyR'&&!e.repeat){reset();syncPose();session.textContent='IN FIELD';}
      else if(e.code==='Escape'){if(document.pointerLockElement===world)document.exitPointerLock();pause();}
      else keys.add(e.code);
    }
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));
  window.addEventListener('blur',()=>{if(playing){if(document.pointerLockElement===world)document.exitPointerLock();pause();}});
  world.addEventListener('webglcontextlost',e=>{e.preventDefault();pause();document.getElementById('error').hidden=false;});
  const step=1/60;
  let previous=0,ambientTime=0,accumulator=0,interpolation=1,frameCount=0,sampleTime=0;
  const fpsDisplay=document.getElementById('fps');
  const clockDisplay=document.getElementById('world-clock'),timeJump=document.getElementById('time-jump');
  let lastClock='';
  timeJump.addEventListener('change',()=>{
    if(timeJump.value!=='cycle'){
      worldMinutes=Number(timeJump.value);reflectionVP=null;
      if(playing)saveProgress();
      timeJump.value='cycle';
    }
  });
  function syncPose(){previousPose={x:player.x,z:player.z,walk};}
  document.addEventListener('visibilitychange',()=>{
    previous=0;accumulator=0;syncPose();
    if(document.hidden&&playing){if(document.pointerLockElement===world)document.exitPointerLock();pause();}
  });
  function frame(ms){
    const raw=previous?Math.max(0,(ms-previous)/1000):0;previous=ms;
    const dt=Math.min(.1,raw);ambientTime+=dt;
    if(playing&&!mapOpen){
      worldMinutes=(worldMinutes+Math.min(raw,.5)*1440/dayLengthSeconds)%1440;
      accumulator+=dt;
      while(accumulator>=step){syncPose();update(step);accumulator-=step;}
      interpolation=accumulator/step;
      saveClock+=dt;if(saveClock>=5){saveClock=0;saveProgress();}
    }else{accumulator=0;syncPose();interpolation=1;}
    if(raw>0&&raw<1){
      frameCount++;sampleTime+=raw;
      if(sampleTime>=1.5){
        const fps=frameCount/sampleTime;
        if(fpsDisplay)fpsDisplay.textContent=Math.round(fps)+' FPS';
        if(quality.value==='auto'){
          if(fps<50){
            renderScale=Math.max(.45,renderScale*clamp(Math.sqrt(fps/55),.65,.96));
            slowFrames=0;
          }
          else if(fps>57){slowFrames++;if(slowFrames>=5){renderScale=Math.min(1,renderScale+.05);slowFrames=0;}}
          else slowFrames=0;
        }
        frameCount=0;sampleTime=0;
      }
    }
    const clock=clockText(worldMinutes);
    if(clock!==lastClock){lastClock=clock;clockDisplay.textContent=clock;}
    resize();
    if(!mapOpen)drawWorld(ambientTime);
    drawHud(ambientTime);requestAnimationFrame(frame);
  }
  reset();continueButton.hidden=!readSave();
  if(!continueButton.hidden)deploy.firstChild.textContent='Start new exploration ';
  requestAnimationFrame(frame);
})();
