// SPDX-License-Identifier: MIT
import type {Vector4} from 'three'

export const clearNightDensity=.00424

// Shared by land, vegetation and water so the shoreline fades with its banks.
export const terrainReach=(compact:boolean,software:boolean)=>software?143:compact?170:240
export const forestReach=(small:boolean)=>small?153:229

/** A tree and the surface under it must disappear into the same horizon.
 * The nearer of the two streaming limits sets the far falloff, even on
 * software renderers where terrain can end before the last trees. */
export function setRangeFog(veil:Vector4,density:number,terrain:number,forest:number){
  const reach=Math.min(terrain,forest)
  // A shorter stream must not impose a permanent fog bank on a sunny
  // street. Scale the floor with clear air, keeping the night calibration.
  const near=1.53*.68/terrain*Math.min(1,density/clearNightDensity)
  // At the limit smoothstep is ~.91. Even without any near haze,
  // exp(-(.91*1.98)^2) leaves less than 4% contrast at tile turnover.
  veil.set(density,near,1.98/reach,1/reach)
}

// In clear air the streaming veil only thickens towards the edge of the
// shared view. All passes use radial distance and mix in linear light.
export const rangeFog=/*glsl*/`
uniform vec4 veil;
float rangeFog(float d){
  float air=veil.x*mix(.68,1.24,smoothstep(55.,180.,d));
  float edge=mix(veil.y,veil.z,smoothstep(.73,1.06,d*veil.w));
  float depth=d*max(air,edge);
  return 1.-exp(-depth*depth);
}
`

export function treeFog(fragment:string){
  return 'uniform vec3 skyTint;\n'+rangeFog+fragment.replace('#include <fog_fragment>','')
    .replace('#include <tonemapping_fragment>',`
      float treeDistance=length(toLeaf);
      float haze=rangeFog(treeDistance);
      #ifdef TONE_MAPPING
        // Protect dark nearby crowns from ACES lift on direct output.
        // In clear air, release this correction as the ground fades or
        // a distant tree can stay dark against a pale, receding bank.
        float recovery=max(haze,treeDistance*veil.w-.36);
        haze*=mix(.085,1.,smoothstep(.027,.45,recovery));
      #endif
      gl_FragColor.rgb=mix(gl_FragColor.rgb,skyTint,haze);
      #include <tonemapping_fragment>`)
}
