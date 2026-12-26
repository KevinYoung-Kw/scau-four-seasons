// SPDX-License-Identifier: MIT
// A limited rough reflection for level, sealed floors and wet pavement.
// The light buffer is linear and opaque. Only eligible surfaces write a
// value above 1 in A, clamped harmlessly when drawing directly to screen.
// Contacts already recover a surface position at half resolution. Reuse
// that position and a second attachment rather than rendering the map again.
export const gloss=/*glsl*/`
layout(location=1) out highp vec4 localReflection;
uniform sampler2D sceneColor;
uniform vec3 vertical;
vec2 projectPoint(vec3 p){return .5-.5*(principal+(p.xy/slope)/p.z);}
vec4 roughReflection(vec2 centre,vec3 p,vec3 normal){
  float coat=texture2D(sceneColor,centre).a-1.;
  if(coat<.006||dot(normal,vertical)<.92||p.z< -26.)return vec4(0.);
  vec3 ray=reflect(normalize(p),vertical);
  float above=dot(ray,vertical);
  if(above<=.012)return vec4(0.);
  float rayLength=.038+.006*(-p.z);
  float previous=0.;
  float start=rayLength;
  for(int i=0;i<18;i++){
    vec3 q=p+ray*rayLength;
    if(q.z>-.12)break;
    vec2 uv=projectPoint(q);
    vec2 edge=min(uv,1.-uv);
    if(min(edge.x,edge.y)<=.002)break;
    float gap=-q.z-linearZ(uv);
    float march=rayLength-previous;
    if(gap>=0.&&gap<.126+march*.88&&rayLength>start*1.2){
      // Refine a bracket only on a plausible crossing. A distant wall
      // behind the body is not a reflection of its silhouette.
      float a=previous,b=rayLength;
      for(int j=0;j<4;j++){
        float mid=(a+b)*.5;
        vec3 hit=p+ray*mid;
        if(-hit.z>linearZ(projectPoint(hit)))b=mid;else a=mid;
      }
      vec3 hit=p+ray*b;
      uv=projectPoint(hit);
      float depthError=abs(-hit.z-linearZ(uv));
      float strength=(1.-smoothstep(.038,.25+.024*b,depthError))*smoothstep(.005,.092,min(edge.x,edge.y));
      strength*=1.-smoothstep(8.,22.,b);
      strength*=1.-smoothstep(11.,26.,-p.z);
      strength*=smoothstep(.017,.143,b*above);
      if(strength>.001){
        vec3 reflected=texture2D(sceneColor,uv).rgb;
        return vec4(min(reflected,vec3(3.1))*strength,strength);
      }
      break;
    }
    previous=rayLength;
    rayLength=rayLength*1.26+.064;
  }
  return vec4(0.);
}
`
