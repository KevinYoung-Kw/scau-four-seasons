// SPDX-License-Identifier: MIT
// Ported from scau-rides/game/rides/driver.js. Use the live vehicle frame
// instead of inspecting renderer internals and matching material names.
const special = new Map(Object.entries({
  f76Gale:'scooter', f76Breeze:'e2-plus', f76Pearl:'b110s', f76Ruby:'e125s',
  f76Maple:'delivery', f76Cloud:'nqi', f76Plum:'uqi', f76Arrow:'formula',
  f76Furrow:'tractor', f76Orchard:'tricycle', f76Post:'courier'
}))
// Local --rides builds replace the asset, keeping the same driving rig.
for (const profile of [...special.values()]) special.set('ws' + profile.replaceAll('-', ''), profile)
export function driverProfile(e) {
  const spec = e.ride
  if (!spec) return
  return special.get(e.view?.asset) ?? (spec.cart ? 'cart' : spec.pedals ? 'pedals' :
    spec.cabin ? spec.cabin.door ? 'saloon' : spec.cabin.steps.length > 1 ? 'coach' : 'shuttle' :
    spec.deck ? 'scooter' : 'moped')
}
const scooters = new Set(['scooter', 'e2-plus'])
const smooth = (a, b, t) => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return u * u * (3 - 2 * u)
}

// Shape-preserving cubic curves. Match velocities at each key. A contact
// held for two keys stays planted, including at the start and end of a step.
function track(rows) {
  const slopes = rows.map((row, i) => row.map((value, k) => {
    if (i === 0 || i === rows.length - 1) return 0
    const a = rows[i - 1], b = rows[i + 1]
    const left = (value - a[k]) / (row[0] - a[0])
    const right = (b[k] - value) / (b[0] - row[0])
    return left * right > 0 ? 2 * left * right / (left + right) : 0
  }))
  return time => {
    const t = Math.max(0, Math.min(1, time))
    const j = Math.max(1, rows.findIndex(key => key[0] >= t))
    const a = rows[j - 1], b = rows[j]
    const dt = b[0] - a[0], u = (t - a[0]) / dt, v = 1 - u
    return a.slice(1).map((x, k) => x + (b[k + 1] - x) * u * u * (1 + 2 * v) +
      dt * u * v * (v * slopes[j - 1][k + 1] - u * slopes[j][k + 1]))
  }
}

// Take a short step up to the floor edge. Both soles stay down until
// the wheel is up and the lifting hand has found the front of the halo.
const prepare = {
  trunk: track([
    [0, 1.46, .91, -.12, -.08, 1.57, 0],
    [.116, 1.321, .872, -.164, -.27, 1.415, 0],
    [.238, 1.061, .854, -.207, -.771, 1.33, -.045],
    [.364, .93, .851, -.19, -1.167, 1.475, -.063],
    [.43, .872, .857, -.156, -1.221, 1.47, -.063],
    [.545, .875, .872, -.17, -1.18, 1.424, -.057],
    [.657, .946, .871, -.18, -1.12, 1.403, -.073],
    [.748, 1.021, .872, -.191, -1.179, 1.326, -.082],
    [.814, 1.043, .93, -.18, -1.257, 1.304, -.083],
    [.912, .848, 1.047, -.16, -1.078, 1.09, -.089],
    [1, .754, 1.114, -.119, -1.112, .985, -.105]
  ]),
  far: track([
    [0, 1.51, .105, -.01, 1.57],
    [.029, 1.51, .105, -.01, 1.57],
    [.111, 1.32, .192, -.045, 1.41],
    [.193, 1.167, .105, -.086, 1.33],
    [.727, 1.167, .105, -.086, 1.33],
    [.785, 1.268, .519, .03, 1.923],
    [.86, 1.002, .905, .083, 1.285],
    [.94, .684, .788, .021, 1.425],
    [1, .684, .788, .021, 1.425]
  ]),
  near: track([
    [0, 1.46, .105, -.226, 1.55],
    [.142, 1.46, .105, -.226, 1.55],
    [.199, 1.31, .176, -.303, 1.43],
    [.275, 1.102, .105, -.347, 1.321],
    [.833, 1.102, .105, -.347, 1.321],
    [.911, 1.075, .35, -.291, 1.244],
    [1, .879, .766, -.218, 1.05]
  ])
}

// Approach the rim between the sill and the halo. Withdraw to the
// outside of the hoop before lifting the palm onto its upper surface.
const guideHand = track([
  [0, 1.29, .921, -.28],
  [.118, 1.05, .891, -.372],
  [.229, .631, .793, -.388],
  [.29, .473, .752, -.391],
  [.351, .36, .752, -.42],
  [.42, .271, .715, -.467],
  [.53, .271, .831, -.677],
  [.575, .392, .818, -.659],
  [.606, .448, .775, -.55],
  [.645, .491, .754, -.413],
  [.692, .534, .885, -.404],
  [.747, .412, .988, -.454],
  [.797, .276, .928, -.392],
  [1, .276, .923, -.392]
])
const supportHand = track([
  [0, 1.29, .921, .059],
  [.139, 1.01, .946, .078],
  [.239, .557, .986, .004],
  [.351, .334, .911, -.169],
  [.448, .334, .903, -.169],
  [.562, .334, .905, -.169],
  [.666, .334, .912, -.169],
  [.798, .334, .914, -.169],
  [.899, .338, .985, -.184],
  [1, .222, 1.025, -.204]
])

// Vehicle-local metres, mirrored for the chosen side. The columns after
// time are pelvis XYZ, spine pitch, yaw towards the car and lateral lean.
// The foot tracks give ankle XYZ and yaw. "Near" is the limb on the
// access side of the cockpit, independent of which foot leads the step.
const enter = {
  trunk: track([
    [0, 1.46, .91, -.12, -.08, 1.57, 0],
    [.085, 1.352, .854, -.124, -.385, 1.53, .048],
    [.193, 1.052, 1.024, -.134, -.574, 1.13, -.056],
    [.31, .754, 1.114, -.119, -1.112, .985, -.105],
    [.425, .553, 1.236, -.065, -1.263, .814, -.042],
    [.525, .335, 1.258, -.063, -1.335, .569, -.056],
    [.62, .096, 1.25, -.057, -1.327, .184, -.064],
    [.706, .006, .992, -.087, -.824, .008, -.036],
    [.802, 0, .676, -.089, -.362, 0, 0],
    [.876, 0, .401, -.135, .024, 0, 0],
    [.934, 0, .256, -.25, .318, 0, 0],
    [.979, 0, .221, -.395, .776, 0, 0],
    [1, 0, .221, -.395, .776, 0, 0]
  ]),
  far: track([
    [0, 1.51, .105, -.01, 1.57],
    [.036, 1.51, .105, -.01, 1.57],
    [.104, 1.249, .467, -.026, 1.47],
    [.158, .996, .775, .009, 1.155],
    [.219, .684, .788, .021, 1.425],
    [.32, .684, .788, .021, 1.425],
    [.46, .365, 1.076, .068, .175],
    [.526, .073, 1.025, .019, -.098],
    [.609, -.082, .578, -.123, .032],
    [.716, -.084, .286, -.212, 0],
    [.795, -.084, .269, -.268, 0],
    [.867, -.084, .236, -.537, 0],
    [.92, -.084, .261, -.924, 0],
    [1, -.084, .335, -1.168, 0]
  ]),
  near: track([
    [0, 1.46, .105, -.226, 1.55],
    [.132, 1.431, .105, -.226, 1.5],
    [.223, 1.24, .315, -.228, 1.43],
    [.318, .855, .783, -.218, 1.04],
    [.389, .628, .754, -.165, .704],
    [.508, .628, .754, -.165, .704],
    [.603, .324, 1.075, .024, .025],
    [.649, .106, 1.021, -.041, .004],
    [.721, .084, .57, -.167, 0],
    [.795, .084, .286, -.176, 0],
    [.868, .084, .238, -.451, 0],
    [.93, .084, .265, -.91, 0],
    [1, .084, .335, -1.168, 0]
  ])
}

// Exit starts with a forward trunk swing before lift-off. Pull the knees
// back, push off the halo, step OUT facing the landing, then absorb the
// step down through a short knee bend before standing upright.
const leave = {
  trunk: track([
    [0, 0, .221, -.395, .776, 0, 0],
    [.051, 0, .224, -.367, .655, -.025, 0],
    [.13, .003, .277, -.238, .246, -.038, -.014],
    [.207, 0, .41, -.134, -.036, -.018, -.013],
    [.29, 0, .673, -.089, -.354, -.016, .015],
    [.387, .012, .954, -.1, -.783, -.075, .043],
    [.495, .123, 1.296, -.066, -1.264, .022, .047],
    [.592, .338, 1.26, -.044, -1.331, .274, -.038],
    [.683, .583, 1.233, -.09, -1.36, .741, -.051],
    [.773, .847, 1.116, -.158, -1.053, .831, .022],
    [.855, 1.164, .929, -.144, -.804, 1.01, .046],
    [.917, 1.378, .782, -.117, -.628, 1.065, .036],
    [.966, 1.458, .863, -.104, -.272, 1.105, -.019],
    [1, 1.46, .916, -.096, -.055, 1.095, 0]
  ]),
  near: track([
    [0, .084, .335, -1.168, 0],
    [.056, .084, .335, -1.168, 0],
    [.145, .084, .226, -.743, 0],
    [.263, .087, .282, -.23, 0],
    [.36, .082, .379, -.167, -.043],
    [.477, .105, 1.044, -.017, -.042],
    [.527, .339, 1.093, -.003, -.539],
    [.599, .618, .767, -.028, -.43],
    [.694, .618, .767, -.028, -.45],
    [.787, 1.046, .603, -.096, -.23],
    [.889, 1.493, .108, -.228, .876],
    [1, 1.493, .108, -.228, 1.31]
  ]),
  far: track([
    [0, -.084, .335, -1.168, 0],
    [.096, -.084, .31, -1.025, 0],
    [.19, -.084, .239, -.563, 0],
    [.335, -.084, .272, -.234, 0],
    [.458, -.086, .372, -.242, 0],
    [.54, -.074, .537, -.219, -.18],
    [.607, .086, 1.048, .018, -.465],
    [.67, .357, 1.096, .052, -.114],
    [.75, .586, .791, -.112, -.397],
    [.791, .586, .791, -.112, -.28],
    [.87, 1.093, .642, -.089, .911],
    [.956, 1.543, .108, .003, 1.782],
    [1, 1.543, .108, .003, 1.84]
  ])
}

// Hips lead the step out. The chest stays over the supporting hands.
const departure = track([[0,0],[.33,0],[.5,-.28],[.63,-.465],[.721,-.327],
  [.799,.002],[.9,.83],[1,1.57]])

// Vehicle-local metres. X is the distance on the entry side of the
// chassis, yaw turns from facing forward to facing across the step.
// Separate ankle tracks give each supporting foot a planted interval.
// Each swing window starts at toe-off and ends with the sole flat.
// The inside foot stays loaded while the outside boot crosses the sill.
const loadCab = {
  tricycle: {
    nearSwing: [.46, .61, .712, .867],
    farSwing: [.18, .282, .364, .487],
    body: track([
      [0,1.08,.912,-.617,1.55,.04], [.16,.836,.875,-.633,1.21,.18],
      [.32,.626,.85,-.638,.93,.33], [.46,.475,.86,-.625,.57,.36],
      [.61,.294,.968,-.558,.3,.45], [.75,.1,1.005,-.463,.1,.47],
      [.89,.012,.935,-.393,.01,.46], [1,0,.937,-.375,0,.436]
    ]),
    far: track([
      [0,1.126,.106,-.503,1.51],[.18,1.126,.106,-.503,1.51],
      [.329,.603,.511,-.607,1.13],[.421,.111,.426,-.617,.813],
      [.467,-.044,.37,-.61,.62],[.553,-.044,.37,-.61,.62],
      [.715,-.124,.37,-.61,.18],[.832,-.169,.37,-.599,-.19],[1,-.169,.37,-.599,-.19]
    ]),
    near: track([
      [0,1.13,.106,-.743,1.51],[.11,.904,.176,-.757,1.18],
      [.208,.672,.106,-.759,.8],[.507,.672,.106,-.759,.8],
      [.615,.523,.425,-.666,.68],[.71,.446,.521,-.617,.36],
      [.855,.169,.37,-.599,.19],[1,.169,.37,-.599,.19]
    ])
  },
  courier: {
    nearSwing: [.46, .61, .712, .867],
    farSwing: [.18, .282, .364, .487],
    body: track([
      [0,1.12,.912,-.61,1.56,.04],[.15,.89,.867,-.626,1.2,.16],
      [.315,.703,.839,-.622,.925,.31],[.444,.57,.874,-.553,.575,.386],
      [.59,.394,.974,-.465,.276,.411],[.73,.199,.97,-.424,.144,.365],
      [.86,.049,.94,-.389,.046,.295],[1,0,.936,-.37,0,.25]
    ]),
    far: track([
      [0,1.16,.106,-.498,1.51],[.184,1.16,.106,-.498,1.51],
      [.317,.619,.557,-.555,1.21],[.399,.204,.541,-.587,.982],
      [.479,-.024,.443,-.585,.635],[.56,-.024,.443,-.585,.635],
      [.69,-.102,.443,-.574,.246],[.813,-.152,.443,-.567,-.18],[1,-.152,.443,-.567,-.18]
    ]),
    near: track([
      [0,1.153,.106,-.74,1.51],[.105,.965,.165,-.758,1.185],
      [.208,.711,.106,-.737,.873],[.51,.711,.106,-.737,.873],
      [.622,.602,.366,-.628,.66],[.713,.46,.531,-.576,.42],
      [.78,.333,.557,-.57,.24],[.851,.177,.538,-.567,.18],
      [.934,.152,.443,-.567,.18],[1,.152,.443,-.567,.18]
    ])
  },
  tractor: {
    // Step onto the lower tread with the foot beside the rear wheel.
    // Bring the other boot up alongside it, then step onto the deck.
    nearSwing: [.62, .712, .803, .911],
    farSwing: [.478, .547, .696, .787],
    body: track([
      [0,1.18,.922,.14,1.56,.03],[.145,1.012,.874,.069,1.425,.181],
      [.293,.874,.889,.041,1.435,.384],[.46,.663,1.119,.048,1.429,.408],
      [.557,.634,1.102,.094,1.343,.364],[.653,.478,1.166,.223,1.195,.246],
      [.729,.321,1.241,.393,.812,.214],[.811,.142,1.225,.575,.296,.209],
      [.916,.025,1.132,.655,.034,.181],[1,0,1.059,.658,0,.18]
    ]),
    far: track([
      [0,1.212,.106,.254,1.57],[.14,1.212,.106,.254,1.57],
      [.217,.935,.478,.135,1.365],[.31,.717,.375,.126,1.356],
      [.462,.717,.375,.126,1.356],[.539,.634,.79,.112,1.442],
      [.635,.304,.788,.185,1.55],[.696,.25,.748,.198,1.485],
      [.777,-.126,.802,.249,.587],[.868,-.202,.772,.292,.138],
      [1,-.206,.729,.311,.074]
    ]),
    near: track([
      [0,1.197,.106,.03,1.55],[.076,1.084,.174,.021,1.41],
      [.153,.956,.106,-.012,1.351],[.298,.956,.106,-.012,1.351],
      [.407,.975,.505,-.054,1.504],[.481,.738,.377,-.045,1.514],
      [.619,.738,.377,-.045,1.514],[.712,.633,.837,.094,1.507],
      [.793,.397,.859,.205,1.106],[.895,.206,.783,.253,.176],
      [1,.206,.729,.311,-.074]
    ])
  }
}

// Dismount in the direction of travel. The steering side is mirrored
// by the engine's chosen exit, which may differ from the boarding side.
function trikeExit(covered) {
  const floor = covered ? .443 : .37
  const heel = covered ? -.567 : -.599
  const width = covered ? .152 : .169
  const spot = covered ? 1.12 : 1.08
  const heading = covered ? .18 : .19
  return {
    body: track([
      [0,0,covered ? .936 : .937,covered ? -.37 : -.375,0,covered ? .25 : .436],
      [.103,.026,.974,-.382,-.054,.379],[.204,.123,.999,-.408,-.235,.47],
      [.32,.245,1.002,-.499,-.546,.318],[.446,.412,.95,-.56,-.812,.274],
      [.55,.543,.88,-.61,-1.08,.253],[.695,.72,.887,-.612,-1.316,.193],
      [.819,.915,.875,-.628,-1.52,.122],[.94,spot-.024,.906,-.622,-1.57,.042],
      [1,spot,.915,-.614,-1.571,.012]
    ]),
    near: track([
      [0,width,floor,heel,heading],[.066,width,floor,heel,heading],
      [.154,.194,.556,-.598,-.182],[.265,.413,.572,-.616,-.766],
      [.372,.62,.398,-.521,-1.077],[.5,.701,.106,-.487,-1.391],
      [.763,.701,.106,-.487,-1.391],[.865,spot-.112,.175,-.485,-1.47],
      [.973,spot-.018,.106,-.5,-1.57],[1,spot-.018,.106,-.5,-1.57]
    ]),
    far: track([
      [0,-width,floor,heel,-heading],[.068,-width,floor,heel,-heading],
      [.19,-.072,floor,covered ? -.547 : -.588,-.797],[.438,covered ? -.055 : .064,floor,covered ? -.566 : -.61,-1.078],
      [.505,covered ? -.055 : .064,floor,covered ? -.566 : -.61,-1.078],[.565,.104,.553,covered ? -.581 : -.59,-1.22],[.621,.406,.554,-.637,-1.294],
      [.686,.823,.376,-.71,-1.39],[.782,spot+.034,.106,-.74,-1.559],
      [1,spot+.034,.106,-.74,-1.559]
    ]),
    nearSwing: [.084,.173,.358,.5],
    farSwing: [.517,.592,.704,.782]
  }
}
const leaveCab = {tricycle:trikeExit(false), courier:trikeExit(true)}

// Stage, forward inclination, turn towards the opening, lateral lean.
const sillCurve = track([[0,0,0,0],[.26,.055,.062,.016],[.56,.074,.041,.029],[.83,.036,.01,.006],[1,.012,0,0]])
const stairCurve = track([[0,0,0,0],[.22,.082,.075,-.04],[.43,.035,.024,.025],[.64,.071,.066,-.03],[.85,.034,.025,.015],[1,.018,0,0]])
const shuttleCurve = track([[0,0,0,0],[.28,.065,.11,.044],[.62,.043,.034,.02],[1,.014,0,0]])
const pushCurve = track([[0,0,0,0],[.34,.084,.063,.02],[.72,.06,.02,.01],[1,.032,0,0]])

export function driver(skin, rim, car, spec, id, stance) {
  const kick = scooters.has(id)
  const formula = id === 'formula'
  const utility = !!loadCab[id]
  const bones = Object.fromEntries(skin.skeleton.bones.map(b => [b.name, b]))
  const parts = ['arm','elbow','sleeve','hand','wrist','thigh','knee','shin','foot','shoulder']
  if (!['hip','spine','thorax','neck','head', ...parts.flatMap(p => [p + 'L', p + 'R'])].every(k => bones[k])) return
  const vec = (x, y, z) => skin.position.clone().set(x, y, z)
  const quat = () => skin.quaternion.clone().identity()
  const pitch = angle => quat().setFromAxisAngle(vec(1, 0, 0), angle)
  const yaw = angle => quat().setFromAxisAngle(vec(0, 1, 0), angle)
  const down = vec(0, -1, 0)
  const unit = vec(1, 1, 1)
  const scratch = skin.matrix.clone()
  const rest = new Map()
  const saved = new Map()
  const digits = Object.keys(bones).filter(k => /^(thumb|pull|hook|fingers|tips|index|little|middle)/.test(k))
  // Measure each link on the actor's actual bind skeleton. Elbow and knee
  // helpers are skin blends, the starts of the lower links are sleeve/shin.
  const bind = name => vec(0, 0, 0).setFromMatrixPosition(
    skin.skeleton.boneInverses[skin.skeleton.bones.indexOf(bones[name])].clone().invert())
  const chain = (start, joint, tip) => {
    // The bind mesh is already posed. Remove the longitudinal scale of
    // each bind bone to recover the length used by the animation rig.
    const length = (a, b) => bind(b).applyMatrix4(
      skin.skeleton.boneInverses[skin.skeleton.bones.indexOf(bones[a])]).length()
    return [length(start, joint), length(joint, tip)]
  }
  const arms = {}, legs = {}, hands = {}, open = {}
  for (const end of ['L', 'R']) {
    arms[end] = chain('arm' + end, 'sleeve' + end, 'wrist' + end)
    legs[end] = chain('thigh' + end, 'shin' + end, 'foot' + end)
    hands[end] = ['hand' + end, ...digits.filter(k => k.endsWith(end))]
    if (formula || utility) {
      const palm = bind('hand' + end)
      for (const name of hands[end]) open[name] = bind(name).sub(palm)
    }
  }
  let weight

  // Wushan animates the bones as siblings. Rebuild their anatomical parent
  // links for blending. A wrist travels in an arc about its elbow even when
  // the walking and riding roots face opposite directions.
  const parents = {spine:'hip', thorax:'spine', neck:'thorax', head:'neck', helmet:'head'}
  for (const end of ['L', 'R']) {
    for (const [child, parent] of Object.entries({
      thigh:'hip', knee:'thigh', shin:'thigh', foot:'shin',
      shoulder:'thorax', arm:'thorax', elbow:'arm', sleeve:'arm',
      wrist:'sleeve', hand:'sleeve'
    })) parents[child + end] = ['hip', 'thorax'].includes(parent) ? parent : parent + end
    for (const name of hands[end].slice(1)) parents[name] = 'hand' + end
  }
  const poses = new Map()
  function set(name, p, q, frame = car) {
    const node = bones[name]
    if (!node) return
    const m = node.matrixWorld
    if (!saved.has(node)) saved.set(node, m.clone())
    if (weight === 1) {
      m.compose(p, q, unit).premultiply(frame.matrixWorld)
      return
    }
    poses.set(name, m.clone().compose(p, q, unit).premultiply(frame.matrixWorld))
  }

  function blend(from) {
    const initial = name => from?.get(bones[name]) ?? bones[name].matrixWorld
    // Convert both poses before writing any parent. The starting pose can
    // already include the last helmet frame, independently of the saved rig.
    const result = new Map()
    for (const [name, target] of poses) {
      const start = initial(name).clone()
      const parent = parents[name]
      const local = target.clone()
      if (poses.has(parent)) {
        start.premultiply(scratch.copy(initial(parent)).invert())
        local.premultiply(scratch.copy(poses.get(parent)).invert())
      }
      const a = vec(0, 0, 0), b = a.clone(), qa = quat(), qb = quat()
      const scale = unit.clone(), end = unit.clone()
      start.decompose(a, qa, scale)
      local.decompose(b, qb, end)
      result.set(name, start.compose(a.lerp(b, weight), qa.slerp(qb, weight), scale.lerp(end, weight)))
    }
    function apply(name) {
      const matrix = result.get(name)
      if (!matrix) return
      const parent = parents[name]
      if (poses.has(parent)) {
        apply(parent)
        matrix.premultiply(bones[parent].matrixWorld)
      }
      bones[name].matrixWorld.copy(matrix)
      result.delete(name)
    }
    for (const name of poses.keys()) apply(name)
    poses.clear()
  }

  // Two-bone IK. Solve along the shoulder-to-wrist axis first, then bend
  // towards the pole. Share any unreachable distance between both links.
  function limb(a, b, pole, [first, second]) {
    const axis = b.clone().sub(a)
    const distance = Math.max(.0001, Math.abs(first - second), axis.length())
    const along = distance >= first + second
      ? distance * first / (first + second)
      : (distance * distance + first * first - second * second) / (2 * distance)
    const bend = Math.sqrt(Math.max(0, first * first - along * along))
    axis.normalize()
    const mid = a.clone().addScaledVector(axis, along).addScaledVector(
      pole.addScaledVector(axis, -axis.dot(pole)).normalize(), bend)
    const upper = quat().setFromUnitVectors(down, mid.clone().sub(a).normalize())
    const lower = quat().setFromUnitVectors(down, b.clone().sub(mid).normalize())
    return [mid, upper, lower]
  }

  // During the gear phase the game moves the helmet from the saddle to
  // the head in player space. Keep both palms on the shell until it settles.
  function putOnHelmet(g) {
    weight = smooth(.08, .22, g)
    if (!weight) return
    const chin = smooth(.685, .792, g)
    const release = smooth(.805, .991, g)
    for (const side of [-1, 1]) {
      const end = side < 0 ? 'L' : 'R'
      const arm = bones['arm' + end]
      const palm = bones['hand' + end]
      const hand = bones.helmet.position.clone().add(vec(.13 * side, .047, .052))
      hand.lerp(bones.head.position.clone().add(vec(.084 * side, -.076, -.092)), chin)
      hand.lerp(arm.position.clone().add(vec(.048 * side, -.431, -.135)), release)
      hand.z -= .085 * Math.sin(Math.PI * release)
      // Keep the elbows forward as the palms pass the crown. A vertical
      // pole flips when the shoulder-to-hand vector crosses straight up.
      const lift = smooth(.38, .58, g) * (1 - smooth(.755, .974, g))
      const pole = vec((.53 + .38 * lift) * side, -1, .16 - 1.31 * lift)
      const [elbow, upper, lower] = limb(arm.position, hand, pole, arms[end])
      const aim = direction => quat().setFromUnitVectors(vec(0, 0, -1), direction.normalize())
        .multiply(pitch(Math.PI / 2))
      upper.copy(aim(elbow.clone().sub(arm.position)))
      lower.copy(aim(hand.clone().sub(elbow)))
      set('shoulder' + end, arm.position, bones.thorax.quaternion.clone().slerp(upper, .42), skin)
      set('arm' + end, arm.position, upper, skin)
      set('elbow' + end, elbow, upper.clone().slerp(lower, .5), skin)
      set('sleeve' + end, elbow, lower, skin)
      set('wrist' + end, hand, lower, skin)
      // Turn the fingertips upright at the strap, then relax the hands downwards.
      const relax = pitch(.25).multiply(palm.quaternion.clone().invert())
      const curl = pitch(.55 * chin).slerp(relax, release)
      for (const name of hands[end]) {
        const bone = bones[name]
        const offset = bone.position.clone().sub(palm.position).applyQuaternion(curl)
        set(name, offset.add(hand), curl.clone().multiply(bone.quaternion), skin)
      }
    }
  }

  // Walk in two short steps. The support ankle always stays on the
  // outside, so reversing the path cannot thread a leg through its neighbour.
  // A stationary exit includes a reverse gear phase even on a kick scooter.
  // Hold a relaxed stance in player space during the invisible loan return.
  // Keep the actor's foot placement and facing, without reaching back to ride.
  function standBeside() {
    // The controller still turns to the saddle to return its loan. Take
    // the standing origin from the actor, but keep the feet facing forward.
    const frame = {matrixWorld: car.matrixWorld.clone().copyPosition(skin.matrixWorld)}
    weight = 1
    for (const [i, node] of skin.skeleton.bones.entries()) {
      if (node.name === 'helmet' || node.name === 'phone') continue
      saved.set(node, node.matrixWorld.clone())
      node.matrixWorld.copy(skin.skeleton.boneInverses[i]).invert().premultiply(frame.matrixWorld)
    }
    for (const s of [-1, 1]) {
      const end = s < 0 ? 'L' : 'R'
      const shoulder = bind('arm' + end)
      const wrist = shoulder.clone().add(vec(s * .069, -.51, -.051))
      const [elbow, upper, lower] = limb(shoulder, wrist, vec(.31 * s, 0, 1), arms[end])
      set('arm' + end, shoulder, upper, frame)
      set('elbow' + end, elbow, upper.clone().slerp(lower, .5), frame)
      set('sleeve' + end, elbow, lower, frame)
      set('wrist' + end, wrist, lower, frame)
      const origin = bind('hand' + end)
      for (const key of hands[end]) set(key, bind(key).sub(origin).add(wrist), quat(), frame)
    }
  }

  let approaching = false, dressing = false, exiting
  function board({stage, side, gear, still, speed, looking = 0, pedals}) {
    const [x, y, z] = spec.foot
    const deck = y + .105
    const t = Math.min(1, Math.max(0, stage))
    if (kick && exiting && t < .225) {
      standBeside()
      if (!t) return
    }
    if (!kick && gear < 1 && bones.helmet && !t) {
      dressing = !exiting
      return putOnHelmet(gear)
    }
    if (t >= .22) dressing = false
    if (dressing) putOnHelmet(1)
    if (gear < 1 && !exiting) approaching = true
    if (t === 1) approaching = false
    const walk = kick && approaching
    const step = walk ? gear : t / .42
    const close = smooth(0, 1, step)
    weight = walk ? smooth(.01, .40, gear) : smooth(0, .225, t)
    if (!weight) return
    const swing = smooth(.30, .74, t)
    const settle = smooth(.58, .99, t)
    const lift = settle * (1 - still)
    const leadStep = smooth(.015, .59, step)
    const supportStep = smooth(.38, 1, step)
    const stand = kick ? .915 + (deck + .79 - .915) * (1 - still) : spec.seat[1] + .105
    const fore = spec.seat[2] + (kick ? .056 : -.022)
    const waiting = kick ? .135 : .036
    const offset = .727 - (kick ? .439 : .372) * close
    const shift = smooth(.18, .84, t)
    const hip = vec(side * (offset * (1 - shift) + .074 * (shift - settle)),
      .9 + (stand - .9) * settle + .032 * (close - settle),
      waiting + (fore - waiting) * settle)
    const turn = rim.quaternion
    const yawAngle = side * (.46 * (close - shift) + (walk ? 1.18 * (1 - close) : 0)) +
      turn.y * .79 * settle
    const lean = Math.max(.125, (fore - spec.grip[2] - .283) * 1.18)
    const slope = .09 + (lean - .09 + .36 * Math.abs(turn.y)) * settle +
      (kick ? .12 : .25) * (close - settle) + (kick ? .04 * smooth(0, 4, Math.abs(speed)) : 0)
    const orientation = yaw(yawAngle)
    const body = orientation.clone().multiply(pitch(-slope))
    const back = (x, y, z = 0) => vec(x, y, z).applyQuaternion(body).add(hip)
    const glance = Math.sin(looking) * .92 * settle
    const look = yaw(yawAngle * .74 + glance).multiply(pitch(-.04 - .19 * (close - settle)))
    const neck = back(0, .553)
    const head = vec(0, .094, -.014).applyQuaternion(look).add(neck)
    const pelvis = yaw(yawAngle * .4).multiply(pitch(kick ? 0 : .26 * settle))
    set('hip', hip, pelvis)
    set('spine', hip, body)
    set('thorax', back(0, .254), body)
    set('neck', neck, look)
    set('head', head, look)
    set('helmet', head, look)
    for (const s of [-1, 1]) {
      const lead = s !== side
      const u = lead ? leadStep : supportStep
      const nearX = kick ? .386 : .444
      const farX = kick ? .198 : .251
      const start = vec(side * (.727 + (lead ? -.106 : .106)), .105, lead ? -.032 : .046)
      const planted = vec(side * (lead ? farX : nearX), .105, waiting + (lead ? -.064 : .076))
      const foot = start.lerp(planted, u)
      foot.y += .07 * Math.sin(Math.PI * u)
      const finish = vec(s * x, deck, z + (kick ? (lead ? -.013 : .126) : .072))
      const pedal = pedals?.[s < 0 ? 0 : 1]
      if (pedal) finish.fromArray(pedal.point).add(vec(0,.108,.076).applyQuaternion(pitch(pedal.pitch)))
      if (lead) {
        foot.lerp(finish, swing)
        foot.y += Math.sin(Math.PI * swing) * (kick ? .114 : .176)
        if (!kick) foot.z -= (pedal ? .272 : .112) * Math.sin(Math.PI * swing)
      } else {
        foot.x += side * ((kick ? .216 : .318) - nearX) * smooth(.48, .90, t)
        foot.y += .045 * Math.sin(Math.PI * smooth(.48, .90, t))
        foot.lerp(finish, lift)
        foot.y += .085 * Math.sin(Math.PI * lift)
        if (kick) foot.z += .141 * Math.sin(Math.PI * lift)
      }
      leg(s, hip, foot, (pedal?.pitch ?? 0) * (lead ? swing : lift), pelvis, yaw(yawAngle * .4))
      const shoulder = back(.192 * s, .465, .012)
      const hang = vec(.04 * s, -.48, -.128).applyQuaternion(orientation).add(shoulder)
      const take = lead ? smooth(.195, .498, t) : walk ? smooth(.34, .98, gear) : smooth(.012, .28, t)
      steer(s, shoulder, body, hang, take, t, orientation)
    }
  }

  function leg(s, hip, foot, tilt, pelvis = quat(), facing = quat(), abduct = 0, raise = 0, openKnee = 0) {
    const end = s < 0 ? 'L' : 'R'
    const thigh = vec(.098 * s, -.008, 0).applyQuaternion(pelvis).add(hip)
    const pole = vec(s * .11, .42, -1).applyQuaternion(facing)
    pole.x += s * abduct
    pole.y += raise
    pole.z += openKnee
    if (formula) pole.lerp(vec(.034 * s, 1, 0), smooth(.192, .5, hip.z - foot.z))
    const [knee, femur, shin] = limb(thigh, foot, pole, legs[end])
    femur.multiply(facing)
    shin.multiply(facing)
    set('thigh' + end, thigh, femur)
    set('knee' + end, knee, femur.clone().slerp(shin, .5))
    set('shin' + end, knee, shin)
    set('foot' + end, foot, facing.clone().multiply(pitch(tilt)))
  }

  // Grip points are measured on the unturned mesh in vehicle coordinates.
  // Apply its actual steering rotation, including the axis tilt on the wheels.
  function steer(s, shoulder, body, start, take, t, facing = quat(), support = 0, outside = false, rail = {}) {
    const {touch = 0, reaching = 0, arc = 0, exitRail = false, bearing = 1} = rail
    const end = s < 0 ? 'L' : 'R'
    const turn = rim.quaternion
    const [x, y, z] = spec.grip
    const local = formula ? vec(s * (x + .031), -.023, .078) :
      id === 'tractor' ? vec(s * (x + .019), .002, .064) :
      vec(s * x, y + .034, z + .065).sub(rim.position)
    // Let the wrist fall behind the knuckles while the fingers stay on
    // the same part of the grip, including when the column is lifted.
    const rake = formula ? .55 + .33 * arc : 0
    let wristShift, palmRotation, fingerRotation
    if (formula && take) {
      // Tilt about the knuckles on the grip. The descending hand needs
      // more deviation than the rising one to keep the elbow outside the ribs.
      const lock = s * turn.z * (1 - arc)
      const flexion = yaw(s * (.21 * (1 - arc) - (lock > 0 ? .59 : 1.9) * lock))
        .multiply(pitch(rake + .185 * lock))
      const pivot = vec(s * .0132, .01, -.078)
      const shift = pivot.clone().sub(pivot.applyQuaternion(flexion))
      local.add(shift)
      // Rotate about the knuckles in the lifted wheel's coordinate system.
      const frame = pitch(columnTravel * arc).multiply(turn)
      const inverse = frame.clone().invert()
      wristShift = shift.applyQuaternion(frame)
      palmRotation = frame.clone().multiply(quat().slerp(flexion, take)).multiply(inverse)
      if (take < 1) {
        const unclench = smooth(.42, .85, take) * Math.sqrt(1 - smooth(.87, 1, take))
        fingerRotation = frame.multiply(yaw(-s * 1.44 * unclench)).multiply(inverse)
      }
    }
    const grip = formula && saved.has(rim) ?
      local.applyMatrix4(scratch.copy(car.matrixWorld).invert().multiply(rim.matrixWorld)) :
      local.applyQuaternion(turn).add(rim.position)
    const hand = start.lerp(grip, take)
    if (formula && take > 0 && take < 1) {
      // Approach from outside the raised rim, keeping the wrists below the bow.
      const cradle = arc * Math.sin(Math.PI * take)
      const hook = smooth(.24, .65, take) * (1 - smooth(.79, 1, take))
      const close = smooth(.83, .944, take) * Math.min(1, (1 - take) * 28)
      hand.y -= .025 * cradle
      const path = vec(s * (.054 * hook + .013 * close), .005 * hook + .003 * close, -.015 * hook + .004 * close)
      hand.add(path.applyQuaternion(pitch(columnTravel * arc)))
    } else if (id === 'tractor') {
      // Keep the path outside the driver's ribs before taking the rim.
      const slide = take * (1 - smooth(.724, .897, t))
      hand.x += s * .047 * slide
      hand.y += .048 * slide
      const relative = hand.clone().sub(shoulder).applyQuaternion(facing.clone().invert())
      const front = smooth(.083, .287, t) * (1 - smooth(.742, .958, t))
      const margin = .192 * front
      if (relative.z > -margin) {
        relative.z += (-margin - relative.z) * (1 - smooth(.065, .20, relative.x * s))
        hand.copy(relative.applyQuaternion(facing)).add(shoulder)
      }
    } else if (!formula) hand.y += .057 * Math.sin(Math.PI * take)
    // Let the shoulder follow the far hand at full lock. Keep both elbows
    // inside the narrow cockpit even with the upper grip raised.
    const reach = hand.distanceTo(shoulder)
    const span = arms[end][0] + arms[end][1] - .005
    if (reach > span) {
      shoulder.lerp(hand, Math.min(.027, reach - span) / reach)
      const gap = hand.distanceTo(shoulder)
      if (gap > span) hand.lerp(shoulder, (1 - span / gap) * (utility ? 1 : 1 - smooth(.81, 1, take)))
    }
    const pole = vec((.36 + .38 * (1 - t)) * s, -1, .29)
    if (formula) {
      const arm = hand.clone().sub(shoulder).normalize()
      pole.crossVectors(arm, vec(1, 0, 0).applyQuaternion(facing))
        .add(vec(s * .19, 0, 0).applyQuaternion(facing)).lerp(vec(.04 * s, -1, .12), take)
    }
    if (id === 'tractor') pole.set(s * .88, -.69, .34)
    if (utility) pole.applyQuaternion(facing)
    if (rail.exitReach) pole.lerp(vec(s * .69, -.31, -.86), rail.exitReach)
    if (formula && !outside) {
      const wide = smooth(.04, .087, t) * (1 - smooth(.245, .535, t))
      pole.lerp(vec(-s * .695, .65, 1.52), wide)
    } else if (outside && support) {
      // Push the elbows out as the knees pass under the forearms.
      const brace = smooth(.204, .41, t) * (1 - smooth(.595, .752, t)) * support
      pole.lerp(vec(s, 0, .17), smooth(0, .61, brace))
      pole.lerp(vec(.56 * s, -.31, -.7), smooth(.22, 1, brace))
    }
    if (reaching) pole.lerp(vec(s * .28, -1, .035), reaching)
    // Lift the elbow with the rim and sweep outside the mirror.
    if (touch) pole.lerp(vec(s * .93, .17, -.31), .7 * touch * arc * arc)
    if (formula) {
      const outward = vec(s, -.31, .16).applyQuaternion(facing)
      const free = (1 - smooth(.414, .545, t)) * (1 - reaching) * (outside ? 1 : smooth(.31, .52, t))
      pole.lerp(outward, .74 * free)
      const tuck = exitRail ? smooth(.565, .713, t) : smooth(.639, .79, t)
      const guide = vec(s, -.12, -.04).lerp(vec(.095 * s, -.24, .94), tuck)
      pole.lerp(guide, smooth(.388, .522, t) * (1 - smooth(.773, .85, t)))
    }
    const [elbow, upper, lower] = limb(shoulder, hand, pole, arms[end])
    if (!formula) upper.multiply(facing)
    lower.multiply(facing)
    if (formula && t > .63) {
      const clear = smooth(.705, .798, t) * (1 - smooth(.913, .967, t))
      // Let the lower arm follow its grip inwards. The raised elbow
      // has less room before it meets the side of the cockpit.
      const roll = s * turn.z
      const inside = .195 + take * roll * (roll > 0 ? .002 : -.071)
      elbow.x += ((inside + (.198 - inside) * clear) * s - elbow.x) * (exitRail ? smooth(.63, .689, t) : smooth(.684, .76, t))
      // Use the clearance target as an elbow guide, not a replacement
      // joint position. Reproject it onto the two-link chain.
      const [joint, , forearm] = limb(shoulder, hand, elbow.clone().sub(shoulder), arms[end])
      elbow.copy(joint)
      lower.copy(forearm)
      const axis = hand.clone().sub(elbow).normalize()
      // Share the steering twist with the forearm, avoiding a pinched wrist.
      const twist = 2 * Math.atan2(axis.dot(vec(turn.x, turn.y, turn.z)), turn.w)
      lower.premultiply(quat().setFromAxisAngle(axis, twist * take))
    }
    if (formula && support) {
      const toward = hand.clone().sub(elbow).normalize()
      const relaxed = quat().setFromUnitVectors(vec(0, 0, -1), toward).multiply(pitch(Math.PI / 2))
      lower.slerp(relaxed, support * (1 - take))
    }
    // In the side opening the thumb opposes the fingers on the edge of
    // the rim. On the rail the heel of the hand supports the driver's weight.
    // Bring the forearm into pronation first, then let the wrist flex within
    // its range. A fixed world-space hand angle used to fold the wrist back.
    let handFrame
    if (formula && (support || reaching)) {
      const reachPose = pitch(columnTravel * touch * arc).multiply(yaw(s * (1.45 - .32 * touch)))
        .multiply(pitch(1.473 - .16 * touch)).multiply(yaw(s * 1.51))
      // While leaning through the side both thumbs face each other.
      // Only turn the far palm over to the opposite rail during the step.
      const across = outside ? 1.5 : -1.55 + 3.12 * smooth(.31, .524, t)
      const inward = across * (1 - .8 * smooth(.67, .796, t))
      const railPose = yaw(s * inward).multiply(pitch(1.686)).multiply(yaw(s * 1.45))
      const target = railPose.slerp(reachPose, reaching)
      const axis = hand.clone().sub(elbow).normalize()
      const swing = quat().setFromUnitVectors(down.clone().applyQuaternion(target), axis)
      const straight = target.clone().premultiply(swing)
      const bend = straight.angleTo(target)
      const amount = Math.max(support, reaching) * (1 - take)
      lower.slerp(straight, amount)
      // Ease into a supported wrist instead of holding a hard stop.
      const limit = .25 + .49 * bearing + .91 * touch
      const flex = 1 / Math.pow(1 + (bend / limit) ** 5, .2)
      handFrame = lower.clone().slerp(straight.slerp(target, flex), amount)
    }
    if (formula) {
      const axis = elbow.clone().sub(shoulder).normalize()
      upper.setFromUnitVectors(down.clone().applyQuaternion(body), axis).multiply(body)
    }
    if (utility) {
      // Turn the forearm over before closing the fingers. The stock
      // palm is still in the walking pose as the first hand approaches.
      const axis = hand.clone().sub(elbow).normalize()
      const grasp = turn.clone().multiply(pitch(id === 'tractor' ? 1.25 : 1.36))
        .multiply(yaw(s * (id === 'tractor' ? .41 : 1.45)))
      const aligned = quat().setFromUnitVectors(down.clone().applyQuaternion(grasp), axis).multiply(grasp)
      if (id === 'tractor') {
        // Use a forward reference on the chest. Blending two swings
        // from world down flips the forearm when it points upwards.
        const forward = vec(0, 0, -1).applyQuaternion(facing)
        lower.setFromUnitVectors(forward, axis).multiply(facing)
          .multiply(pitch(Math.PI / 2)).multiply(yaw(s * .31 * take))
        lower.slerp(aligned, smooth(.71, .942, t))
        if (support) {
          // Place the palm across the rail and curl the fingertips
          // over its inner edge. Keep forearm roll about the elbow axis.
          const palm = yaw(-s * 2.405).multiply(pitch(1.374)).multiply(yaw(s * 1.48))
          const swing = quat().setFromUnitVectors(down.clone().applyQuaternion(palm), axis)
          lower.slerp(swing.multiply(palm), support)
          handFrame = lower.clone().slerp(palm, support * .61 / Math.max(.61, lower.angleTo(palm)))
        }
      } else lower.slerp(aligned, take)
      const bend = lower.angleTo(grasp)
      const closing = id === 'tractor' ? smooth(.663, .935, t) : take
      handFrame ??= lower.clone().slerp(grasp, closing * .48 / Math.max(.48, bend))
    }
    // The shoulder helper carries the sleeve seam. Split the swing
    // there and roll the upper arm about its own axis, not the torso's.
    // The two bind shoulders and the armpit weights are asymmetric.
    const seam = formula ? vec(s < 0 ? -.016 : .025, .01, -.014).applyQuaternion(body).add(shoulder) : shoulder
    set('shoulder' + end, seam, body.clone().slerp(upper, formula ? .51 : .35))
    if (formula) upper.multiply(yaw(s < 0 ? -.51 : .42))
    set('arm' + end, shoulder, upper)
    set('elbow' + end, elbow, upper.clone().slerp(lower, .5))
    set('sleeve' + end, elbow, lower)
    // The wrist weights extend halfway up the forearm. Rotating that
    // joint as a rigid part of the handlebar would fold the skin inwards.
    set('wrist' + end, hand, lower)

    // Preserve the native finger curl. Cache it only in the straight pose
    // so switching cameras during a turn cannot apply steering twice.
    const palm = bones['hand' + end]
    const neutral = t === 1 && Math.abs(turn.w) > .99999
    const angle = quat().slerp(turn, take)
    if (id === 'tractor') angle.multiply(pitch(.346 * take))
    if (arc) angle.premultiply(pitch(columnTravel * arc * take))
    const curled = rest.get('hand' + end)?.[1] ?? palm.quaternion
    const follow = handFrame ?? lower.clone()
    // The wheel grip persists in the game pose. Uncurl the fingers
    // as the palm leaves the wheel to press flat against the halo.
    const relax = formula || utility ? 1 - take : 0
    const relaxed = relax ? follow.clone() : null
    const grasp = bearing * support * (1 - reaching) * relax
    follow.multiply(curled.clone().invert()).slerp(angle, utility ? smooth(.81, .997, t) : take)
    for (const name of hands[end]) {
      const node = bones[name]
      if (neutral && !rest.has(name))
        rest.set(name, [node.position.clone().sub(palm.position), node.quaternion.clone()])
      const cached = rest.get(name)
      const offset = cached ? cached[0].clone() : node.position.clone().sub(palm.position)
      const rotation = cached ? cached[1] : node.quaternion
      const rotate = utility || cached || take < 1 || arc ? follow : quat()
      // Leave the thumb on the driver's side of the grip as the fingers close.
      if (formula && name.startsWith('thumb')) offset.z += .009 + .002 * arc * take
      offset.applyQuaternion(rotate)
      const q = rotate.clone().multiply(rotation)
      if (relax) {
        const delta = open[name].clone()
        const phalanx = relaxed.clone()
        if ((touch || grasp) && delta.y < -.05) {
          const thumb = name.startsWith('thumb')
          const curl = quat().setFromAxisAngle(vec(0, 0, -s), touch * (thumb ? -.23 : .46) + grasp * (thumb ? -.14 : id === 'tractor' ? .81 : .29))
          phalanx.multiply(curl)
          if (delta.y < -.1) {
            const knuckle = open['fingers' + end]
            delta.sub(knuckle).applyQuaternion(curl).add(knuckle)
            phalanx.multiply(curl)
          }
        }
        offset.lerp(delta.applyQuaternion(relaxed), relax)
        q.slerp(phalanx, relax)
      }
      // Straighten the distal joints before the fingers pass the rim.
      if (fingerRotation && open[name].y < -.10 && !name.startsWith('thumb')) {
        q.premultiply(fingerRotation)
        const extend = smooth(.45, .776, take) * (1 - smooth(.87, 1, take))
        offset.x += s * (.014 * Math.sin(Math.PI * take) + .01 * extend)
        offset.addScaledVector(vec(0, 0, 1).applyQuaternion(pitch(columnTravel * arc)),
          .014 * (1 - smooth(.52, .8, take)) * smooth(.16, .45, take))
      }
      if (palmRotation) {
        if (name === 'hand' + end) q.premultiply(palmRotation)
        else offset.addScaledVector(wristShift, -take)
      }
      set(name, offset.add(hand), q)
    }
  }

  function cabin({stage, side}, transition) {
    const tractor = id === 'tractor'
    const covered = id === 'courier'
    const out = transition?.kind === 'dismount'
    const leaving = out && leaveCab[id]
    let progress = transition?.progress ?? stage
    if (leaving) {
      // Ease through the grip release. Rolling exits use fewer ticks,
      // so the inside wrist needs more time to clear the handlebar.
      progress += .024 * (smooth(.052,.184,progress) - 2 * smooth(.14,.348,progress)
        + smooth(.306,.496,progress))
    }
    const t = out ? 1 - progress : progress
    const path = leaving || loadCab[id]
    weight = leaving ? (transition.planted ?? 1) : smooth(0, .141, t)
    if (!weight) return
    // One foot at a time. On exit lead with the outside foot and
    // unweight the inside foot only after the hips have cleared the seat.
    const step = leaving ? progress : out ? t + .049 * Math.sin(2 * Math.PI * t) : t
    const [x, y, z, turn, lean] = path.body(step)
    const hip = vec(side * x, y, z)
    const offset = leaving && transition.offset
    if (offset) hip.add(offset)
    const settle = smooth(.75, .98, leaving ? t : step)
    const steerAngle = tractor ? 0 : rim.quaternion.y * settle
    const chest = leaving ? path.body(step + .082 * smooth(.044,.197,step))[3] : turn
    const facing = yaw(side * chest + (id === 'tricycle' ? 1.64 : 1) * steerAngle)
    const hinge = lean + (id === 'tricycle' ? 1.48 : .76) * Math.abs(steerAngle) + (out && tractor ? .034 * Math.sin(Math.PI * t) : 0)
    const body = facing.clone().multiply(pitch(-hinge))
    // Lean along the frame as the bars turn. Rotating that lean with
    // the bars pulls the outside shoulder away from the far hand.
    if (id === 'tricycle') body.slerp(pitch(-hinge).multiply(facing), settle)
    const pelvis = yaw(side * turn).multiply(pitch(.2 * settle))
    const back = (x, h, z = 0) => vec(x,h,z).applyQuaternion(body).add(hip)
    const look = leaving
      ? yaw(-side * Math.PI / 2 * smooth(.017,.454,step) + .64 * steerAngle)
        .multiply(pitch(-.045 - .38 * smooth(.055,.29,step) * (1 - smooth(.55,.925,step))))
      : yaw(side * path.body(step + (out ? -.092 : .073))[3] + .64 * steerAngle)
        .multiply(pitch(-.045 - .34 * smooth(.012, .294, step) * (1 - smooth(.55, .92, step))))
    const neck = back(0, .55)
    const head = vec(0, .094, -.015).applyQuaternion(look).add(neck)
    set('hip', hip, pelvis)
    set('spine', hip, body)
    set('thorax', back(0, .254), body)
    set('neck', neck, look)
    set('head', head, look)
    set('helmet', head, look)
    for (const s of [-1, 1]) {
      const end = s < 0 ? 'L' : 'R'
      const near = side === s
      const [fx, fy, fz, footYaw] = (near ? path.near : path.far)(step)
      const foot = vec(fx * side, fy, fz)
      if (offset) {
        // Keep stepping if the player walks before the native turn ends.
        const stride = Math.sin(offset.x * side * Math.PI / .48) * (near ? 1 : -1)
        foot.add(offset)
        foot.x += side * .145 * stride
        foot.y += .064 * Math.max(0, stride)
      }
      const toe = yaw(side * footYaw)
      if (leaving && !covered && !near) {
        // Pivot on the heel over the centre rib.
        const pivot = smooth(.072,.121,step) * (1 - smooth(.158,.212,step))
        toe.multiply(pitch(.228 * pivot))
        foot.y += .004 * pivot
      }
      const thigh = vec(.098 * s, -.008, 0).applyQuaternion(pelvis).add(hip)
      const gap = foot.distanceTo(thigh)
      const span = legs[end][0] + legs[end][1] - .001
      if (gap > span) foot.lerp(thigh, 1 - span / gap)
      const climb = smooth(.09,.24,step) * (1 - smooth(.645,.845,step))
      let bias = covered ? .039 : .14
      if (leaving) {
        // Turn the inside knee clear of the courier's cowl, then let
        // it follow the boot as the trailing foot passes the pedal.
        const cowl = covered ? .34 * (1 - smooth(.134,.229,step)) : 0
        bias = near ? -.055 : -(.416 + cowl) * (1 - smooth(.46, covered ? .612 : .585,step))
      }
      const kneeYaw = side * (turn * .58 + footYaw * .42 + bias * climb)
      const pole = vec(s * .166, .15, -1).applyQuaternion(yaw(kneeYaw))
      if (tractor) {
        const lift = near ? smooth(.586, .688, step) * (1 - smooth(.7,.802,step)) : 0
        const yawKnee = side * (turn * .43 + footYaw * .57 + .253 * lift)
        pole.set(s * (near ? .11 : .05), .12, -1).applyQuaternion(yaw(yawKnee))
      }
      const [knee, femur, shin] = limb(thigh, foot, pole, legs[end])
      // A hinge knee has one transverse axis for both segments.
      // Derive it from the actual bend plane, including on the step.
      const right = foot.clone().sub(knee).cross(knee.clone().sub(thigh)).normalize()
      const align = (rotation, joint, parent) => {
        const up = parent.clone().sub(joint).normalize()
        rotation.setFromRotationMatrix(scratch.makeBasis(right, up, right.clone().cross(up)))
      }
      align(femur, knee, thigh)
      align(shin, foot, knee)
      // Let a free boot bank with the shin during the pivot, then
      // flatten the sole on the tread before it carries weight.
      const [start, lift, land, plant] = near ? path.nearSwing : path.farSwing
      const clear = smooth(start, lift, step) * (1 - smooth(land, plant, step))
      const bank = quat().setFromUnitVectors(vec(1,0,0).applyQuaternion(toe), right)
      toe.premultiply(quat().slerp(bank, clear * .77))
      set('thigh' + end, thigh, femur)
      set('knee' + end, knee, femur.clone().slerp(shin, .5))
      set('shin' + end, knee, shin)
      // Only the tractor has a raked footrest. Keep trike soles flat.
      if (tractor) toe.multiply(pitch(.377 * smooth(.704, .9, step)))
      set('foot' + end, foot, toe)

      const shoulder = back(s * .192, .465)
      if (leaving) {
        // Free the leading arm before stepping down, leaving the other
        // hand on the inside grip until the hips start to turn.
        const take = 1 - (near ? smooth(.032,.216,step) : smooth(.113,.34,step))
        const balance = smooth(.065,.26,step) * (1 - smooth(.661,.982,step))
        const swing = Math.sin((step - .432) * 10) * balance
        const free = vec(s * (.065 + (near ? .125 : .089) * balance), -.491 + .176 * balance,
          -.087 - (near ? .113 : .103) * balance + (near ? .121 : -.07) * swing)
          .applyQuaternion(facing).add(shoulder)
        if (!near) {
          const reach = smooth(.104,.235,step) * (1 - smooth(.426,.597,step))
          free.lerp(vec(shoulder.x + side * .321, covered ? 1.306 : 1.236, covered ? -.851 : -.833), reach)
        }
        const exitReach = covered && !near ? smooth(.226,.324,step) * (1 - smooth(.425,.579,step)) : 0
        steer(s, shoulder, body, free, take, t, facing, 0, false, {exitReach})
        continue
      }
      const cross = smooth(.09, .33, step) * (1 - smooth(.655, .932, step))
      const loose = tractor
        ? vec(s * (.045 + .102 * cross), -.49 + .235 * cross, -.106 - (near ? .183 : .125) * cross)
        : vec(s * (.085 + (near ? .036 : .12) * cross), -.47 + .235 * cross, -.106 - .125 * cross)
      loose.applyQuaternion(facing).add(shoulder)
      if (tractor) {
        const rail = vec(side * .452, 1.245, .637)
        const brace = near ? vec(side * .263, 1.388, .033) : rail
        const reach = smooth(.081,.309,step)
        const release = near ? 0 : smooth(.493,.667,step)
        loose.lerp(brace, reach)
        loose.y += (near ? .12 : .302) * Math.sin(Math.PI * reach)
        if (!near) {
          const reachAcross = vec(.125 * s, -.167, -.286).applyQuaternion(facing).add(shoulder)
          loose.lerp(reachAcross, release)
          loose.y += .142 * Math.sin(Math.PI * release)
        }
      } else if (near) {
        // Keep the near hand in front of its own shoulder as the
        // rider turns from the door to face the handlebars.
        const reach = smooth(.303, .619, step)
        const guide = vec(side * (covered ? .66 : .526), covered ? 1.196 : 1.205,
          covered ? -.824 : -.954)
        if (covered) loose.x += side * .143 * cross * (1 - reach)
        loose.lerp(guide, reach)
        loose.y += .024 * Math.sin(Math.PI * reach)
      } else {
        // Lead the far hand around the chest instead of drawing it
        // through the waist as the rider steps across the floor.
        loose.lerp(vec(-side * .143, covered ? 1.204 : 1.158, covered ? -.64 : -.795),
          smooth(.284, .622, step))
      }
      const hold = tractor ? (near ? .877 : .944) : near ? (covered ? .747 : .72) : .86
      const take = smooth(hold - (near ? (tractor ? .334 : .265) : .3), hold, step)
      const support = tractor && !near ? smooth(.171,.306,step) * (1 - smooth(.49,.621,step)) : 0
      steer(s, shoulder, body, loose, take, step, facing, support)
    }
  }

  // Pivot the steering column about its lower journal to clear the knees.
  // Keep the steering angle and the display in the same moving frame.
  const columnTravel = -.777
  function tiltColumn(lift) {
    if (!lift) return
    const journal = vec(0, .515, -.718)
    const rotation = pitch(columnTravel * lift)
    const local = rim.matrix.clone().makeRotationFromQuaternion(rotation)
    local.setPosition(journal.clone().sub(journal.clone().applyQuaternion(rotation)))
    saved.set(rim, rim.matrixWorld.clone())
    rim.matrixWorld.copy(car.matrixWorld).multiply(local).multiply(rim.matrix)
  }

  // Cabin mounts reserve the last 164 simulation ticks for boarding.
  // Preserve the last known duration if an obstruction pauses the clock.
  const boardingTicks = 164
  let mountTicks = boardingTicks
  function race(sample, transition, entry) {
    const {side} = sample
    const out = transition?.kind === 'dismount'
    const ready = entry?.time != null
    const path = ready ? prepare : out ? leave : enter
    // Stage only covers the middle 65% of a cabin interaction. Use the
    // full animation clock, excluding any walk to a distant entry point.
    // A cancelled action still follows the engine's own decreasing clock.
    const progress = transition?.progress ?? 1
    let t = progress
    if (transition?.kind === 'mount') {
      const fraction = transition.reversing ? progress : 1 - progress
      if (transition.remaining != null && fraction > 0)
        mountTicks = Math.round(transition.remaining / fraction)
      if (sample.pose?.align < 1 && !entry) return
      t = Math.max(0, 1 - (1 - progress) * mountTicks / boardingTicks)
    }
    if (ready) t = entry.time
    else if (entry && !out) t = .31 + .69 * t
    weight = out ? 1 - smooth(.902, 1, t) : smooth(0, ready ? .129 : .092, t)
    if (!weight && out) return

    const lift = out ? smooth(.015, .112, t) * (1 - smooth(.71, .91, t)) :
      ready ? smooth(.413, .54, t) : smooth(.086, .31, t) * (1 - smooth(.894, .996, t))
    tiltColumn(lift)
    const [x, y, z, incline, turn, baseline] = path.trunk(t)
    const press = ready ? smooth(.254, .4, t) * (1 - smooth(.575, .72, t)) : 0
    const lean = incline + .158 * press
    const roll = baseline - .119 * press
    const hip = vec(side * x, y, z)
    // Unfold the knees as the lifting forearm passes over the mirror.
    if (ready) hip.y += .024 * Math.sin(Math.PI * lift)
    const seated = ready ? 0 : out ? 1 - smooth(.02, .31, t) : smooth(.741, 1, t)
    const facing = yaw(side * turn)
    const tilt = quat().setFromAxisAngle(vec(0, 0, 1), side * roll - .314 * seated * rim.quaternion.z)
    const body = facing.clone().multiply(tilt).multiply(pitch(lean))
    const pivot = out ? smooth(.69, .964, t) : 0
    const hipTurn = out ? departure(t)[0] : path.trunk(t + .009)[4]
    const pelvis = yaw(side * hipTurn).multiply(pitch(.39 * seated + .29 * Math.min(0, lean)))
    // Hinge through both lumbar and thoracic joints instead of folding
    // the entire torso through the thighs about the hip.
    const curl = .404 * smooth(.1, 1, -lean) + .174 * (1 - smooth(.303, .708, Math.abs(lean)))
    const lumbar = body.clone().multiply(pitch(curl))
    const chest = body.clone().multiply(pitch(-curl))
    const rib = vec(0, .254, 0).applyQuaternion(lumbar).add(hip)
    const back = (x, y, z = 0) => vec(x, y - .254, z).applyQuaternion(chest).add(rib)
    const neck = back(0, .55)
    // Look towards the next support before committing the hips.
    const glance = path.trunk(t + .067)[4]
    const look = out ? glance - .51 * smooth(0, .35, t) * (1 - smooth(.61, .92, t)) : glance
    const level = yaw(side * (look - .825 * pivot)).multiply(pitch(.01 - .225 * (1 - seated) + .435 * Math.min(0, lean)))
    const head = vec(0, .09, -.032).applyQuaternion(level).add(neck)
    set('hip', hip, pelvis)
    set('spine', hip, lumbar)
    set('thorax', rib, chest)
    set('neck', neck, level)
    set('head', head, level)
    set('helmet', head, level)

    for (const s of [-1, 1]) {
      const near = s === side
      const [fx, fy, fz, turnFoot] = (near ? path.near : path.far)(t)
      const tuck = ready ? 0 : out ? smooth(.282, .418, t) * (1 - smooth(.46, .56, t)) :
        smooth(.629, .709, t) * (1 - smooth(.747, .816, t))
      const spreadKnee = ready ? 0 : near ? (out ? smooth(.394, .479, t) * (1 - smooth(.501, .62, t)) : 0)
        : out ? smooth(.5, .62, t) * (1 - smooth(.645, .75, t)) :
          smooth(.029, .178, t) * (1 - smooth(.406, .572, t))
      const ankle = vec(fx * side, fy, fz + (near ? .058 * tuck : 0))
      // Open the leading knee before the foot starts across the level hoop.
      const raise = near ? 0 : ready ? smooth(.813, .971, t) :
        out ? smooth(.58, .65, t) * (1 - smooth(.7, .784, t)) :
          smooth(.179, .302, t) * (1 - smooth(.346, .482, t))
      leg(s, hip, ankle, .78 * seated, pelvis, yaw(turnFoot * side),
        (near ? .197 : .041) * spreadKnee, raise * (out ? .65 : 1.26), out ? 0 : raise * .795)
      // Elevate and protract the shoulder that is bearing the weight.
      const stretch = !near ? 0 : ready ? smooth(.684, .817, t) :
        out ? smooth(.526, .701, t) * (1 - smooth(.76, .868, t)) : 1 - smooth(.32, .472, t)
      const shoulder = back((.196 - seated * .015 + .01 * stretch) * s, .465 + .035 * stretch, .008 - .024 * stretch)
      if (ready) {
        const [hx, hy, hz] = (near ? guideHand : supportHand)(t)
        const palm = vec(hx * side, hy, hz)
        const touch = near ? smooth(.316, .396, t) * (1 - smooth(.553, .61, t)) : 0
        if (touch) {
          // The wrist tracks the outboard grip in column coordinates.
          const handle = vec(s * .271, .12, .027).applyMatrix4(
            scratch.copy(car.matrixWorld).invert().multiply(rim.matrixWorld))
          palm.lerp(handle, touch)
        }
        const hold = near ? smooth(.247, .413, t) : smooth(.169, .335, t)
        const bearing = near ? smooth(.704, .789, t) : 1 - smooth(.831, .996, t)
        const reach = near ? smooth(.117, .305, t) * (1 - smooth(.702, .831, t)) : 0
        steer(s, shoulder, chest, palm, 0, .31 * t, facing, hold, near, {bearing, touch, reaching:reach, arc:lift})
        continue
      }
      const delay = near ? 0 : .025
      // Once facing forward the hands take the wheel in the same order
      // from either side. The rail contacts still follow the leading foot.
      const gripDelay = s > 0 ? .025 : 0
      const take = out ? 1 - smooth(.074 + gripDelay, .217 + gripDelay, t) :
        smooth(.806 + gripDelay, .93 + gripDelay, t)
      const support = out ? 1 - smooth(near ? .695 : .464, near ? .871 : .701, t) :
        smooth(near ? .096 : .345, near ? .31 : .55, t)
      const reach = out ? smooth(.223 + delay, .346 + delay, t) :
        1 - smooth(.682 + .39 * delay, .814 + delay, t)
      const spread = out ? .1 + .122 * Math.sin(Math.PI * smooth(.44, .96, t)) :
        .065 + .052 * Math.sin(Math.PI * smooth(.015, .67, t))
      const swing = out ? (near ? .118 : -.047) * Math.sin(Math.PI * smooth(.48, .97, t)) :
        (near ? -.087 : .074) * Math.sin(Math.PI * smooth(.045, .5, t))
      const balance = out ? 1 - smooth(.714, .97, t) : smooth(.02, .218, t)
      const brace = vec(s * spread, -.508 + .093 * balance, -.057 - .151 * balance + swing).applyQuaternion(facing).add(shoulder)
      // Hands clear the halo from above. The supported palm stays put
      // while the shoulder rises and the elbow extends.
      const forward = out ? .092 * smooth(.165, .237, t) :
        .085 * smooth(.62, .74, t) * (1 - smooth(.796, .851, t))
      const rail = vec((out ? .146 : .107) * s, .836, -.285 - forward)
        .lerp(vec((near ? .276 : .273) * s, .923, -.392), reach)
      // Roll from the heel of the palm onto the fingers under load.
      if (out) {
        rail.y += (near ? .009 : .003) * reach * (1 - smooth(.615, .695, t))
        if (near) rail.y += .005 * (1 - smooth(.31, .407, t)) + .008 * smooth(.402, .468, t) * (1 - smooth(.52, .59, t))
        rail.y += .036 * smooth(.202, .281, t) * (1 - smooth(.33, .401, t))
        if (!near) rail.y += .003 + .026 * smooth(.405, .486, t)
      } else {
        rail.y += (near ? .007 : .012) * smooth(.31, .37, t)
        if (!near) rail.y += .011 * smooth(.46, .53, t) * (1 - smooth(.55, .646, t))
      }
      rail.y += (out && near ? .118 : .135) * Math.sin(Math.PI * reach)
      brace.lerp(rail, support)
      brace.y += .181 * Math.sin(Math.PI * support)
      if (!near) brace.y += .15 * (1 - support) * balance + (out ? .132 * Math.sin(Math.PI * smooth(.73, .948, t)) : 0)
      if (entry && !near && t < .55) {
        const [hx, hy, hz] = supportHand(1)
        const change = smooth(.31, .55, t)
        const rest = vec(hx * side, hy, hz)
        brace.copy(rest.lerp(rail, change))
        brace.y += .081 * Math.sin(Math.PI * change)
        steer(s, shoulder, chest, brace, 0, t, facing, 1, false, {bearing:smooth(.414, .53, t)})
      } else {
        const bearing = smooth(.56, .87, reach) * support
        steer(s, shoulder, chest, brace, take, out ? 1 - t : t, facing, support, near, {exitRail:out, arc:lift, bearing})
      }
    }
  }

  // Attachments can be traversed again for the camera / shadow pass.
  // Match their local transform as well as the skinning palette.
  const sockets = new Map()
  function syncSocket(node, matrix) {
    if (!node?.parent) return
    sockets.set(node, [node.position.clone(), node.quaternion.clone(), node.scale.clone()])
    scratch.copy(node.parent.matrixWorld).invert().multiply(matrix)
      .decompose(node.position, node.quaternion, node.scale)
    node.updateMatrixWorld(true)
  }

  // Use the contact points already solved against the moving door,
  // step, pedal or handle. The player's controller owns those points.
  // Move the torso first, then solve both arms to the planted wrists.
  function enclosed(sample, transition) {
    const inverse = car.matrixWorld.clone().invert()
    const local = name => scratch.copy(inverse).multiply(bones[name].matrixWorld)
    const at = name => vec(0,0,0).setFromMatrixPosition(local(name))
    const rotation = name => quat().setFromRotationMatrix(local(name))
    const {stage, side, steer, speed} = sample
    const cart = !!spec.cart
    const low = !!spec.cabin?.door
    const stairs = (spec.cabin?.steps.length ?? 0) > 1
    const out = transition?.kind === 'dismount'
    const moving = stage < 1 && stage > 0
    const seated = smooth(.68, 1, stage)
    // Duck under the roof in a low car, rock forward over the leading
    // foot on the coach steps and shift weight onto the trolley handle.
    const [lean, twist, bank] = (cart ? pushCurve : low ? sillCurve :
      stairs ? stairCurve : shuttleCurve)(stage)
    weight = smooth(.01, .22, stage)
    if (!weight) return
    const look = side * twist * (out ? 1.24 : 1)
    const bend = -lean - (cart && !sample.inBasket ? .034 * Math.min(2, Math.abs(speed)) : 0)
    const delta = yaw(look).multiply(pitch(bend)).multiply(
      quat().setFromAxisAngle(vec(0,0,1), side * bank - steer * seated * .048))
    const hip = at('hip')
    const rotated = name => at(name).sub(hip).applyQuaternion(delta).add(hip)
    const chest = delta.clone().multiply(rotation('thorax'))
    const neck = rotated('neck')
    const gaze = yaw(look + (out ? side * -.18 * Math.sin(Math.PI * stage) : 0))
      .multiply(pitch(bend * .45))
    const head = at('head').sub(at('neck')).applyQuaternion(gaze).add(neck)
    const eyes = gaze.clone().multiply(rotation('head'))
    const shell = bones.helmet && at('helmet').sub(at('head')).applyQuaternion(gaze).add(head)
    set('spine', hip, delta.clone().multiply(rotation('spine')))
    set('thorax', rotated('thorax'), chest)
    set('neck', neck, gaze.clone().multiply(rotation('neck')))
    set('head', head, eyes)
    if (shell) set('helmet', shell, eyes)
    for (const sign of [-1,1]) {
      const end = sign < 0 ? 'L' : 'R'
      const shoulder = rotated('arm' + end)
      const wrist = at('wrist' + end)
      const pole = at('elbow' + end).sub(shoulder)
      // The leading elbow clears the sill before the other hand lets
      // go of the wheel. Preserve steering handoffs and finger poses.
      pole.x += sign * (moving ? .075 : .014)
      pole.y -= cart ? .15 : .07
      const [elbow, upper, lower] = limb(shoulder, wrist, pole, arms[end])
      const aim = (name, a, b) => {
        const q = rotation(name)
        return quat().setFromUnitVectors(down.clone().applyQuaternion(q),
          b.clone().sub(a).normalize()).multiply(q)
      }
      upper.copy(aim('arm' + end, shoulder, elbow))
      lower.copy(aim('sleeve' + end, elbow, wrist))
      set('shoulder' + end, shoulder, chest.clone().slerp(upper, .4))
      set('arm' + end, shoulder, upper)
      set('elbow' + end, elbow, upper.clone().slerp(lower,.5))
      set('sleeve' + end, elbow, lower)
      set('wrist' + end, wrist, lower)
    }
  }

  // The cart controller hands control back to the pedestrian immediately.
  // Ease the actual last grip into the new walking pose in player space.
  const grasp = new Map()
  function rememberGrip() {
    const inverse = bones.hip.parent.matrixWorld.clone().invert()
    for (const end of ['L','R']) {
      for (const name of ['shoulder'+end,'arm'+end,'elbow'+end,'sleeve'+end,'wrist'+end,...hands[end]]) {
        const local = grasp.get(name) ?? scratch.clone()
        grasp.set(name, local.copy(inverse).multiply(bones[name].matrixWorld))
      }
    }
  }

  const animate = formula ? race : utility ? cabin : spec.cabin || spec.cart ? enclosed : board
  return {
    release(progress) {
      weight = 1 - smooth(0,1,progress)
      for (const [name, local] of grasp) {
        const p = vec(0,0,0), q = quat()
        local.decompose(p, q, unit.clone())
        p.z += .046 * Math.sin(progress * Math.PI)
        set(name, p, q, bones.hip.parent)
      }
      if (poses.size) blend()
      skin.skeleton.update()
      return saved.size
    },
    pose(sample, transition, entry) {
      if (sample.mode === 'ride') exiting = undefined
      else if (animate === board && exiting === undefined)
        exiting = transition?.kind === 'dismount'
      animate(sample, transition, entry)
      if (poses.size) {
        const starting = (formula || utility) && (entry || transition?.kind === 'mount')
        blend(starting ? stance : undefined)
      }
      if (saved.size) {
        if (formula && saved.has(bones.thorax)) {
          // Take up slack in the shirt as the arms fold in. These are
          // skinning matrices of sibling bones. Apply after blending so
          // the correction neither moves the joints nor scales the hands.
          const shirt = vec(1 - .134 * weight, 1, 1 - .035 * weight)
          const cuff = vec(1 - .094 * weight, 1, 1 - .094 * weight)
          bones.spine.matrixWorld.scale(shirt)
          bones.thorax.matrixWorld.scale(shirt)
          bones.armL.matrixWorld.scale(cuff)
          bones.armR.matrixWorld.scale(cuff)
        }
        if (animate === board && saved.has(bones.head) && saved.has(bones.helmet)) {
          syncSocket(bones.head, bones.head.matrixWorld)
          if (bones.helmet?.visible) {
            const shell = bones.head.matrixWorld.clone()
            shell.multiply(scratch.makeTranslation(0, .009, 0)).scale(vec(1.033, 1.043, 1.033))
            syncSocket(bones.helmet, shell)
          }
        }
        skin.skeleton.update()
        // Rigid attachments, unlike the skinned hands, have child transforms.
        for (const node of saved.keys())
          for (const child of node.children) child.updateMatrixWorld(true)
      }
      if (spec.cart && sample.mode === 'ride' && !sample.inBasket) rememberGrip()
      return saved.size
    },
    restore() {
      for (const [node, [p, q, scale]] of sockets) {
        node.position.copy(p)
        node.quaternion.copy(q)
        node.scale.copy(scale)
        node.updateMatrix()
      }
      sockets.clear()
      for (const [node, matrix] of saved) {
        node.matrixWorld.copy(matrix)
        for (const child of node.children) child.updateMatrixWorld(true)
      }
      if (saved.size) skin.skeleton.update()
      saved.clear()
    }
  }
}
