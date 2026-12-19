import { T, V, TAU, PI, clamp } from './common.js';
import { mesh, standard, scatter, texture, surface } from './scene.js';
import { rigid } from './physics.js';

// All maps are served locally. Normal and roughness data stay linear.
export async function sceneryTextures(){
 const urls={road:'asphalt_01_diff',aggregate:'asphalt_01_nor_gl',rough:'asphalt_01_rough',grass:'leafy_grass_diff',stone:'cliff_side_diff',rockNormal:'cliff_side_nor_gl',brick:'brick_wall_001_diff',brickNormal:'brick_wall_001_nor_gl'};
 const loader=new T.TextureLoader();
 return Object.fromEntries(await Promise.all(Object.entries(urls).map(async ([name,file])=>{
   const tex=await loader.loadAsync('/materials/'+file+'.jpg');
   if(file.endsWith('diff'))tex.colorSpace=T.SRGBColorSpace;
   tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=6;
   return [name,tex];
 })))
}
export function roadSurface(g,city=false){
 const {road,aggregate,rough}=g.maps;
 const m=standard(0xffffff,{map:road,normalMap:aggregate,normalScale:new T.Vector2(.23,.23),roughnessMap:rough,roughness:.86,metalness:.055});
 const water={value:0};m.userData.water=water;
 m.onBeforeCompile=shader=>{
  shader.uniforms.film=water;
  shader.vertexShader='varying vec2 vRoad;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvRoad=uv;');
  shader.fragmentShader='varying vec2 vRoad; uniform float film;\n'+shader.fragmentShader
   .replace('#include <map_fragment>',`
     vec2 gravelUV=vRoad*vec2(4.26,3.37);
     vec3 grit=texture2D(map,gravelUV).rgb;
     float big=texture2D(map,vRoad*.55+vec2(.117,.417)).r;
     float tracks=min(abs(vRoad.x-.312),abs(vRoad.x-.688));
     float wear=1.-smoothstep(.012,.045,abs(tracks-.041));
     float stain=clamp(big*3.9,.07,.57);
     diffuseColor.rgb*=mix(grit,vec3(big),.14)*(.91+stain)*vec3(.88,.95,1.);
     diffuseColor.rgb*=1.-${city?'0.0':'0.21'}*wear;
   `)
   .replace('#include <roughnessmap_fragment>',`
     float grainRough=texture2D(roughnessMap,gravelUV).g;
     float roughnessFactor=clamp(.54+grainRough*.42-film*(.23+stain*.31),.21,.94);
   `).replace('#include <normal_fragment_maps>',`
    vec3 n=texture2D(normalMap,gravelUV).xyz*2.-1.;
    n.xy*=normalScale*(1.-film*.34);
    normal=normalize(tbn*n);
   `);
 };
 m.customProgramCacheKey=()=>city?'avenuePBR':'circuitPBR';
 return m;
}
export function makeRidges(g){
 const {stone,rockNormal}=g.maps;
 for(let band=0;band<3;band++){
  const verts=[],colors=[],tri=[],uv=[],rings=512,steps=22;
  for(let i=0;i<=rings;i++){
   const a=i*TAU/rings;
   const ridge=48+24*Math.cos(a*5+band)+16*Math.sin(12*a)+9*Math.sin(29*a+band)+3*Math.sin(77*a)+2*Math.cos(124*a);
   for(let j=0;j<=steps;j++){
    const h=j/steps,r=243+band*96+122*h+8*Math.sin(a*19+h*5)+2*Math.cos(72*a);
    const edge=a+.012*Math.sin(j*.69+a*22);
    const y=-5+Math.pow(h,1.47)*(ridge+band*26)+Math.sin(35*a+h*8)*5*h+Math.cos(138*a+j*.64)*3*h;
    verts.push(104+Math.cos(edge)*r,y,Math.sin(edge)*r);
    const snow=clamp((y-96+5*Math.sin(68*a))/23,0,1);
    const color=new T.Color(0x45583d).lerp(new T.Color(0xa09ba3),clamp((y-4)/32,0,1)).lerp(new T.Color(0xe7e4da),snow);
    colors.push(...color.toArray());uv.push(48*i/rings,(y+.35*r)/28);
    const k=i*(steps+1)+j;
    if(i&&j)tri.push(k,k-1,k-steps-1,k-steps-1,k-1,k-steps-2);
   }
  }
  const geo=surface(verts,tri,uv);geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const m=standard(0xffffff,{map:stone,normalMap:rockNormal,normalScale:new T.Vector2(.8,.8),roughness:1,vertexColors:true,side:T.DoubleSide});
  m.onBeforeCompile=s=>s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
    vec3 cliff=texture2D(map,vMapUv).rgb;
    float crest=smoothstep(.46,.73,vColor.b);
    diffuseColor.rgb*=mix(vec3(.44)+cliff*1.18,vec3(.84)+cliff*.25,crest);
  `);
  mesh(g.scene,geo,m).castShadow=false;
 }
}
// Render a distant silhouette from the same model used close to the camera.
function canopyCard(g,asset){
 const rt=new T.WebGLRenderTarget(384,384,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
 const s=new T.Scene(),dim=asset.size,span=Math.max(dim.x,dim.y,dim.z)*1.13;
 const cam=new T.OrthographicCamera(-span/2,span/2,span/2,-span/2,.01,span*4);
 cam.position.set(0,dim.y*.5,span*2);cam.lookAt(0,dim.y*.5,0);
 const sun=new T.DirectionalLight(0xffedcc,2.25);sun.position.set(-3,6,2);
 s.add(sun,new T.HemisphereLight(0xfff4e1,0x879676,2.3));
 for(const part of asset.parts)s.add(new T.Mesh(part.geo,part.mat));
 const r=g.renderer,target=r.getRenderTarget(),color=r.getClearColor(new T.Color()),alpha=r.getClearAlpha();
 r.setRenderTarget(rt);r.setClearColor(0x000000,0);r.render(s,cam);
 r.setRenderTarget(target);r.setClearColor(color,alpha);
 const geo=new T.PlaneGeometry(span,span);geo.translate(0,dim.y/2,0);
 const mat=standard(0xbac7bc,{map:rt.texture,alphaTest:.28,side:T.DoubleSide,roughness:.9});
 return {mat,geo,rt};
}
export class Greenery{
 constructor(g,library){
  this.g=g;this.batches=[];this.last=new V(1e5,1e5,1e5);this.q=-1;
  const patches={EzAspenMedium:[],EzOakLarge:[],EzPineLarge:[],EzBush:[]};
  let seed=29421;
  const rng=()=>((seed=seed*16807%2147483647)/2147483647);
  const add=(name,x,z,h)=>{
    const size=library[name].size;
    const p=new V(x,-.06,z),scale=h/size.y;
    const o=new T.Object3D();o.position.copy(p);o.rotation.y=rng()*TAU;o.scale.setScalar(scale);o.updateMatrix();
    patches[name].push({p,scale,mat:o.matrix.clone(),shade:new T.Color().setHSL(.18+rng()*.12,.09+rng()*.15,.73+rng()*.19)});
    // Tree trunks are solid; trunk thickness grows with the tree (about 4.5% of its height).
    // Only trees a car can reach get a collider (inside the circuit, or within a jump of the barrier).
    const reach=(x>4&&x<143&&z>-111&&z<126)||Math.abs(g.track.nearest(p).offset)<19;
    if(name!=='EzBush'&&reach){const t=Math.min(.75,Math.max(.3,h*.045));rigid(g,0,x,2,z,t,4,t);}
  };
  for(const z of [-93,-82,-71,-28,-14,0,14,33,43,78,94,105])for(const x of [22,135]){
   add((z%2===0?'EzAspenMedium':'EzOakLarge'),x,z,6.6+3.6*rng());
   add('EzBush',x+1,z-2,1.25+rng()*.67);
  }
  for(let i=0;i<355;i++){
    const a=g.track.at(i/355*g.track.len),p=a.p.addScaledVector(a.right,(i%2?-1:1)*(14+38*rng()));
    if((p.x>4&&p.x<143&&p.z>-111&&p.z<126)||Math.abs(g.track.nearest(p).offset)<13)continue;
    const kind=p.z>119||p.x>190?'EzPineLarge':rng()<.46?'EzOakLarge':'EzAspenMedium';
    if(rng()<.8)add(kind,p.x,p.z,5+rng()*11);
    if(rng()<.63)add('EzBush',p.x+1,p.z,1.28+rng()*1.75);
  }
  const shadows=[];
  for(const [name,items] of Object.entries(patches)){
   const asset=library[name],sil=canopyCard(g,asset);
   const fill=(geo,mat,cast)=>{
    const o=new T.InstancedMesh(geo,mat,items.length);
    o.castShadow=cast;o.receiveShadow=true;o.frustumCulled=false;o.count=0;
    o.instanceMatrix.setUsage(T.DynamicDrawUsage);g.scene.add(o);return o;
   };
   const near=asset.parts.map(part=>fill(part.geo,part.mat,true));
   this.batches.push({items,near,far:fill(sil.geo,sil.mat,false),sil,shrub:name==='EzBush'});
   for(const {p,scale} of items){
    const sz=Math.min(9,asset.size.x*scale*1.15);shadows.push([p.x,.008,p.z,sz,sz,1,0,-PI/2]);
   }
  }
  const shade=texture(64,64,x=>{const a=x.createRadialGradient(32,32,1,32,32,32);a.addColorStop(0,'#080b10be');a.addColorStop(1,'#11111100');x.fillStyle=a;x.fillRect(0,0,64,64)});
  scatter(g.scene,new T.PlaneGeometry(),new T.MeshBasicMaterial({transparent:true,map:shade,depthWrite:false,opacity:.65}),shadows,false);
 }
 update(){
   const g=this.g,eye=g.camera.position;
   if(this.q===g.quality&&this.last.distanceToSquared(eye)<1.44)return;
   this.q=g.quality;this.last.copy(eye);
   const obj=new T.Object3D();
   for(const {items,near,far,shrub} of this.batches){
    let close=0,away=0;
    const radius=[16,36,56][g.quality]*(shrub?.7:1);
    for(const {p,scale,mat,shade} of items){
     const r=eye.distanceToSquared(p);
     if(r> (shrub?165:310)**2)continue;
     if(r<radius**2){
      for(const o of near){o.setMatrixAt(close,mat);o.setColorAt(close,shade)}
      close++;
     }else{
      obj.position.copy(p);obj.rotation.y=Math.atan2(eye.x-p.x,eye.z-p.z);obj.scale.setScalar(scale);obj.updateMatrix();
      far.setMatrixAt(away,obj.matrix);far.setColorAt(away++,shade);
     }
    }
    for(const o of [...near,far]){
     o.count=o===far?away:close;o.visible=o.count>0;if(close||away){o.instanceMatrix.needsUpdate=true;if(o.instanceColor)o.instanceColor.needsUpdate=true}
    }
   }
 }
}
