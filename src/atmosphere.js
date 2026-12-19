import {T,V,clamp} from './common.js';

// 3D density field shared by all frames. The cloud layer is sampled along the
// actual viewing ray, so the near and far edges move at different rates.
function noiseVolume(){
 const N=64,bytes=new Uint8Array(N*N*N);
 let seed=8567;
 const random=()=>((seed=seed*16807%2147483647)/2147483647);
 for(const [freq,w] of [[4,.46],[8,.29],[16,.16],[32,.09]]){
   const grid=Float32Array.from({length:freq**3},random);
   const t=(x,y,z)=>grid[(x%freq)+freq*((y%freq)+freq*(z%freq))];
   const fade=x=>x*x*(3-2*x),step=freq/N;
   let idx=0;
   for(let z=0;z<N;z++)for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const px=x*step,py=y*step,pz=z*step,a=px|0,b=py|0,c=pz|0;
    const fx=fade(px-a),fy=fade(py-b),fz=fade(pz-c);
    let total=0;
    for(let k=0;k<2;k++)for(let j=0;j<2;j++)
      total+=((1-fx)*t(a,b+j,c+k)+fx*t(a+1,b+j,c+k))*(j?fy:1-fy)*(k?fz:1-fz);
    bytes[idx++]+=Math.floor(w*255*total)
   }
 }
 const tex=new T.Data3DTexture(bytes,N,N,N);
 tex.format=T.RedFormat;tex.type=T.UnsignedByteType;tex.minFilter=tex.magFilter=T.LinearFilter;
 tex.wrapS=tex.wrapT=tex.wrapR=T.RepeatWrapping;tex.needsUpdate=true;return tex;
}
export function air(g){
 const m=g.sky.material;
 const volume=noiseVolume();
 Object.assign(m.uniforms,{cloudField:{value:volume},samples:{value:7}});
 m.fragmentShader='uniform highp sampler3D cloudField;uniform int samples;\n'+m.fragmentShader.replace('gl_FragColor=vec4(col,1.);',`
 if(direction.y>.026&&samples>0) {
   float trans=1.;vec3 scattered=vec3(0.);
   float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
   for(int j=0;j<12;j++){
    if(j>=samples||trans<.025)break;
    float f=(float(j)+.47+.17*jitter)/float(samples);
    float ray=(160.+87.*f-cameraPosition.y)/max(.05,direction.y);
    vec3 pt=(cameraPosition+direction*ray)*vec3(.0017,.0037,.0017)+vec3(clock*.002,0.,clock*.00056);
    float d=texture(cloudField,pt).r+.22*texture(cloudField,pt*3.1).r;
    float rho=smoothstep(.545-storm*.12,.79-storm*.12,d)*smoothstep(.0,.19,f)*(1.-smoothstep(.65,1.,f));
    float extinction=exp(-rho*6.6/float(samples));
    float shade=clamp(.69+4.*(d-.11-texture(cloudField,pt+vSunDirection*.045).r),.09,1.);
    vec3 day=mix(vec3(.25,.16,.22),vec3(1.32,.78,.49),shade*.75+.22*f);
    vec3 layer=mix(vec3(.027,.047,.11)*(.35+shade),day,dusk);
    layer=mix(layer,vec3(.22,.27,.36)*(.11+.9*dusk)*(.47+shade),storm*.88);
    layer+=pow(max(0.,dot(direction,vSunDirection)),33.)*vec3(2.,.98,.37)*dusk*(1.-storm);
    scattered+=trans*(1.-extinction)*layer;
    trans*=extinction;
   }
   col=mix(col,col*trans+scattered,smoothstep(.026,.17,direction.y)*.91);
 }
 gl_FragColor=vec4(col,1.);`);
 // Integrate height-dependent extinction in view space, preserving distant peaks.
 const original=T.ShaderChunk.fog_fragment;
 T.ShaderChunk.fog_fragment=original.replace('float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );',`
   float opticalDepth=fogDensity*vFogDepth;
   #ifdef STANDARD
    vec3 delta=-vViewPosition*mat3(viewMatrix);
    float height=delta.y*.055;
    float column=abs(height)>.002?(1.-exp(-clamp(height,-3.,12.)))/height:1.;
    float layer=clamp(exp(-max(0.,cameraPosition.y)*.055)*column,0.,1.2);
    vec2 center=cameraPosition.xz+delta.xz*.47;
    float bank=.91+.14*sin(center.x*.026+center.y*.044)*cos(center.y*.063);
    opticalDepth*=mix(.62,1.06,layer)*bank;
   #endif
   float fogFactor=1.-exp(-opticalDepth*(.31+.79*opticalDepth));
  `);
}
export function carFinish(g){
 const model=g.player.model;
 for(const car of g.cars){
   const m=car.model.paint;
   m.clearcoat=1;m.clearcoatRoughness=.062;m.roughness=.194;m.metalness=.54;
   const glass=car.model.glass;
   glass.color.set(0x112239);glass.roughness=.095;glass.metalness=.22;glass.opacity=.79;
   glass.specularIntensity=1;glass.clearcoatRoughness=.048;glass.ior=1.52;
 }
 // Bake a local environment at the start line and in the street district.
 // The car itself and transparent wet-road layer are excluded from the probe.
 const cache=new Map();
 g.reflectionProbe=()=>{
   const c=g.player;
   const useLocal=g.quality>0&&(!c.dead);
   const district=g.free&&c.b.position.x>13&&c.b.position.x<142&&Math.abs(c.b.position.z)<116;
   const key=Number(g.night)*2+Number(district);
   let env=cache.get(key);
   if(useLocal&&!env){
     const rt=new T.WebGLCubeRenderTarget(128,{type:T.HalfFloatType});
     const cam=new T.CubeCamera(.45,4500,rt);
     const excluded=[...g.cars.flatMap(v=>[v.model.root,v.model.shadow]),g.climate.mirror,g.climate.drops,...g.particles.batches,...(g.pickups?[g.pickups.cans,g.pickups.rings]:[])];
     const visible=excluded.map(o=>o.visible),auto=g.renderer.shadowMap.autoUpdate,shadows=g.renderer.shadowMap.enabled;
     excluded.forEach(o=>o.visible=false);g.renderer.shadowMap.autoUpdate=false;g.renderer.shadowMap.enabled=false;
     cam.position.set(district?36:-2,1.21,district?52:22);
     try{
       cam.update(g.renderer,g.scene);
       env=g.pmrem.fromCubemap(rt.texture);cache.set(key,env);
     }finally{
       excluded.forEach((o,i)=>o.visible=visible[i]);g.renderer.shadowMap.autoUpdate=auto;g.renderer.shadowMap.enabled=shadows;rt.dispose();
     }
   }
   const tex=useLocal?env.texture:g.night?g.scene.environment:g.hdrEnv.texture;
   if(model.paint.envMap!==tex||model.glass.envMap!==tex){
    model.paint.envMap=tex;model.paint.envMapIntensity=g.night?1.36:1.08;
    model.glass.envMap=tex;model.glass.envMapIntensity=g.night?1.16:.91;
    model.paint.needsUpdate=true;model.glass.needsUpdate=true;
   }
 };
}
