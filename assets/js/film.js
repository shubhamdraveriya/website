import * as THREE from "three";

// Render in linear light, blur the highlights through a chain of small targets, then grade.
export function film(renderer) {
  const type = THREE.HalfFloatType, main = new THREE.WebGLRenderTarget(4, 4, { type, samples: 4 });
  const chain = Array.from({ length: 6 }, () => new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false }));
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene();
  quad.frustumCulled = false;
  stage.add(quad);
  const pass = (uniforms, frag, extra = {}) => new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, ...extra,
    vertexShader: "varying vec2 U; void main(){ U=uv; gl_Position=vec4(position.xy,0.,1.); }", fragmentShader: `varying vec2 U; ${frag}`,
  });
  const down = pass({ tex: { value: null }, d: { value: new THREE.Vector2() }, cut: { value: 0 } },
    `uniform sampler2D tex; uniform vec2 d; uniform float cut;
     vec3 s(vec2 o){ vec3 c=texture2D(tex,U+o*d).rgb; if(!(c.r+c.g+c.b<1e4)) c=vec3(0.); c=min(c,vec3(12.)); float m=max(c.r,max(c.g,c.b)); return cut>0.?c*smoothstep(cut,cut*2.2,m)/(1.+m*.12):c; }
     void main(){ gl_FragColor=vec4((s(vec2(0.))*4.+s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))/8.,1.); }`);
  const up = pass({ tex: { value: null }, d: { value: new THREE.Vector2() } },
    `uniform sampler2D tex; uniform vec2 d; vec3 s(float x,float y){ return texture2D(tex,U+vec2(x,y)*d).rgb; }
     void main(){ gl_FragColor=vec4((s(-1.,0.)+s(1.,0.)+s(0.,-1.)+s(0.,1.))/6.+(s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.))/12.,1.); }`,
    { blending: THREE.AdditiveBlending, transparent: true });
  const grade = pass({ tex: { value: main.texture }, glow: { value: chain[0].texture }, t: { value: 0 } },
    `uniform sampler2D tex, glow; uniform float t;
     vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
     void main(){
       vec3 c=texture2D(tex,U).rgb+texture2D(glow,U).rgb*.2;
       c=aces(c*.92);
       c=mix(c*12.92,1.055*pow(max(c,vec3(.0031308)),vec3(1./2.4))-.055,step(.0031308,c));
       float g=fract(sin(dot(gl_FragCoord.xy+fract(t)*61.,vec2(12.9898,78.233)))*43758.5453)-.5;
       gl_FragColor=vec4(c+g*.022,1.);
     }`);
  const draw = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(stage, cam); };
  return {
    size(w, h) {
      main.setSize(w, h);
      chain.forEach((c, i) => c.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    },
    render(scene, camera, t) {
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);
      const auto = renderer.autoClear;
      chain.forEach((c, i) => {
        const src = i ? chain[i - 1] : main;
        down.uniforms.tex.value = src.texture;
        down.uniforms.d.value.set(1 / src.width, 1 / src.height);
        down.uniforms.cut.value = i ? 0 : 0.95;
        draw(down, c);
      });
      renderer.autoClear = false;
      for (let i = chain.length - 1; i > 0; i--) {
        up.uniforms.tex.value = chain[i].texture;
        up.uniforms.d.value.set(1 / chain[i].width, 1 / chain[i].height);
        draw(up, chain[i - 1]);
      }
      renderer.autoClear = auto;
      grade.uniforms.t.value = t;
      draw(grade, null);
    },
  };
}
