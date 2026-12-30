import * as THREE from './vendor/three.module.js';

// Periodic value noise produces repeatable, mipmapped material maps without downloads.
export function makeSurfaceMaps(kind='stone',size=128) {
  const heights=new Float32Array(size*size), tones=new Float32Array(size*size);
  const hash=(x,y)=>{let n=Math.imul(x+31,374761393)^Math.imul(y+73,668265263);
    n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;};
  const noise=(u,v,f)=>{
    const x=u*f,y=v*f,i=Math.floor(x),j=Math.floor(y);
    let a=x-i,b=y-j;a=a*a*(3-2*a);b=b*b*(3-2*b);
    const h=(X,Y)=>hash((X+f)%f,(Y+f)%f);
    return (h(i,j)*(1-a)+h(i+1,j)*a)*(1-b)+(h(i,j+1)*(1-a)+h(i+1,j+1)*a)*b;
  };
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size,v=y/size,i=y*size+x;
    const broad=noise(u,v,4),mid=noise(u,v,16),fine=noise(u,v,64);
    const streak=kind==='metal'?Math.pow(Math.max(0,Math.sin((u*47+mid*.07)*Math.PI*2)),18)*.18:0;
    heights[i]=broad*.35+mid*.25+fine*.16-streak;
    tones[i]=Math.max(0,Math.min(1,.56+broad*.19+mid*.13+fine*.10-streak*.6));
  }
  const albedo=new Uint8Array(size*size*4),normal=new Uint8Array(size*size*4),rough=new Uint8Array(size*size*4);
  const at=(x,y)=>heights[((y+size)%size)*size+(x+size)%size];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=y*size+x,k=i*4,t=tones[i];
    const dx=(at(x-1,y)-at(x+1,y))*2.4,dy=(at(x,y-1)-at(x,y+1))*2.4;
    const inv=1/Math.hypot(dx,dy,1);
    albedo.set([t*255,t*255,t*255,255],k);
    normal.set([(dx*inv*.5+.5)*255,(dy*inv*.5+.5)*255,(inv*.5+.5)*255,255],k);
    const r=kind==='metal' ? .30+t*.32 : .57+t*.36;
    rough.set([r*255,r*255,r*255,255],k);
  }
  function texture(data,color=false){
    const t=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
    t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;
    t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;
    if(color)t.colorSpace=THREE.SRGBColorSpace;
    t.needsUpdate=true;return t;
  }
  return {map:texture(albedo,true),normalMap:texture(normal),roughnessMap:texture(rough)};
}

const screenVertex=`
  varying vec2 vUv;
  void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
`;
// A quarter-resolution bloom chain and a depth-aware, height-dependent fog composite.
export class IslandEffects {
  constructor(renderer,touch) {
    this.renderer=renderer;this.touch=touch;
    const gl=renderer.getContext(),hdr=!!gl.getExtension('EXT_color_buffer_float');
    const type=hdr?THREE.HalfFloatType:THREE.UnsignedByteType;
    this.main=new THREE.WebGLRenderTarget(1,1,{type,depthBuffer:true});
    this.main.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
    const options={type,depthBuffer:false};
    this.a=new THREE.WebGLRenderTarget(1,1,options);
    this.b=new THREE.WebGLRenderTarget(1,1,options);
    const material=(fragmentShader,uniforms,extra={})=>new THREE.ShaderMaterial({
      vertexShader:screenVertex,fragmentShader,uniforms,depthTest:false,depthWrite:false,...extra
    });
    this.extract=material(`
      varying vec2 vUv;uniform sampler2D image;uniform vec2 pixel;uniform float threshold;
      void main(){
        vec3 c=vec3(0.);
        for(int x=0;x<2;x++)for(int y=0;y<2;y++){
          vec3 s=texture2D(image,vUv+(vec2(float(x),float(y))-.5)*pixel*2.).rgb;
          float l=max(s.r,max(s.g,s.b));
          c+=s*smoothstep(threshold,threshold+.45,l)*.25;
        }
        gl_FragColor=vec4(c,1.);
      }`,{image:{value:null},pixel:{value:new THREE.Vector2()},threshold:{value:hdr?1.05:.72}});
    this.blur=material(`
      varying vec2 vUv;uniform sampler2D image;uniform vec2 stepUV;
      void main(){
        vec3 c=texture2D(image,vUv).rgb*.227027;
        c+=(texture2D(image,vUv+stepUV*1.3846).rgb+texture2D(image,vUv-stepUV*1.3846).rgb)*.316216;
        c+=(texture2D(image,vUv+stepUV*3.2308).rgb+texture2D(image,vUv-stepUV*3.2308).rgb)*.070270;
        gl_FragColor=vec4(c,1.);
      }`,{image:{value:null},stepUV:{value:new THREE.Vector2()}});
    this.composite=material(`
      varying vec2 vUv;
      uniform sampler2D image,bloom,depth;
      uniform mat4 inverseVP;
      uniform vec3 eye,beacon,beam;
      uniform float daylight;
      uniform vec2 pixel;
      float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
      void main(){
        vec3 c=texture2D(image,vUv).rgb;
        vec3 n=texture2D(image,vUv+vec2(0.,pixel.y)).rgb;
        vec3 s=texture2D(image,vUv-vec2(0.,pixel.y)).rgb;
        vec3 e=texture2D(image,vUv+vec2(pixel.x,0.)).rgb;
        vec3 w=texture2D(image,vUv-vec2(pixel.x,0.)).rgb;
        float hi=max(luma(c),max(max(luma(n),luma(s)),max(luma(e),luma(w))));
        float lo=min(luma(c),min(min(luma(n),luma(s)),min(luma(e),luma(w))));
        if(hi-lo>max(.055,hi*.16)){
          vec2 dir=vec2(-(luma(n)-luma(s)),luma(e)-luma(w));
          dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+.035),-2.,2.)*pixel;
          vec3 edge=(texture2D(image,vUv+dir*.5).rgb+texture2D(image,vUv-dir*.5).rgb)*.5;
          c=mix(c,edge,.65);
        }
        float d=texture2D(depth,vUv).x;
        vec4 wp=inverseVP*vec4(vUv*2.-1.,d*2.-1.,1.);
        vec3 delta=wp.xyz/wp.w-eye;
        float dist=min(length(delta),95.);
        vec3 ray=normalize(delta);
        float trans=1.;vec3 scatter=vec3(0.);
        for(int i=0;i<FOG_STEPS;i++){
          float t=(float(i)+.5)/float(FOG_STEPS);
          vec3 p=eye+ray*dist*t;
          float density=(.0025+.009*exp(-max(p.y,0.)*.23))*dist/float(FOG_STEPS);
          vec3 light=p-beacon;
          float cone=smoothstep(.955,.995,dot(normalize(light),beam))/(1.+dot(light,light)*.008);
          vec3 tint=mix(vec3(.035,.068,.10),vec3(.28,.37,.42),daylight)+vec3(.16,.43,.52)*cone*(1.-daylight);
          float segment=exp(-density);
          scatter+=trans*(1.-segment)*tint;trans*=segment;
        }
        c=c*trans+scatter+texture2D(bloom,vUv).rgb*.72;
        c*=vec3(.96,1.015,1.045);
        c=mix(vec3(luma(c)),c,1.06);
        c*=1.-.13*dot(vUv-.5,vUv-.5);
        gl_FragColor=vec4(max(c,vec3(0.)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,{image:{value:null},bloom:{value:null},depth:{value:null},inverseVP:{value:new THREE.Matrix4()},
        eye:{value:new THREE.Vector3()},beacon:{value:new THREE.Vector3()},beam:{value:new THREE.Vector3()},
        pixel:{value:new THREE.Vector2()},daylight:{value:0}},{defines:{FOG_STEPS:touch?3:5}});
    this.quadScene=new THREE.Scene();this.quadCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,2);
    this.quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),this.extract);
    this.quad.frustumCulled=false;this.quadScene.add(this.quad);
    this.width=0;this.height=0;this.size=new THREE.Vector2();
  }
  resize(){
    this.renderer.getDrawingBufferSize(this.size);
    const w=Math.max(1,this.size.x),h=Math.max(1,this.size.y);
    if(w===this.width&&h===this.height)return;
    this.width=w;this.height=h;this.main.setSize(w,h);
    this.bw=Math.max(1,Math.floor(w/4));this.bh=Math.max(1,Math.floor(h/4));
    this.a.setSize(this.bw,this.bh);this.b.setSize(this.bw,this.bh);
  }
  pass(material,target){
    this.quad.material=material;this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene,this.quadCamera);
  }
  render(scene,camera,beacon,beam,daylight=0){
    const r=this.renderer;this.resize();
    r.setRenderTarget(this.main);r.render(scene,camera);
    this.extract.uniforms.image.value=this.main.texture;
    this.extract.uniforms.pixel.value.set(1/this.width,1/this.height);
    this.pass(this.extract,this.a);
    this.blur.uniforms.image.value=this.a.texture;this.blur.uniforms.stepUV.value.set(1.5/this.bw,0);
    this.pass(this.blur,this.b);
    this.blur.uniforms.image.value=this.b.texture;this.blur.uniforms.stepUV.value.set(0,1.5/this.bh);
    this.pass(this.blur,this.a);
    const u=this.composite.uniforms;
    u.image.value=this.main.texture;u.bloom.value=this.a.texture;u.depth.value=this.main.depthTexture;
    u.inverseVP.value.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
    u.eye.value.copy(camera.position);u.beacon.value.copy(beacon);u.beam.value.copy(beam);
    u.daylight.value=daylight;
    u.pixel.value.set(1/this.width,1/this.height);
    this.pass(this.composite,null);
  }
}
