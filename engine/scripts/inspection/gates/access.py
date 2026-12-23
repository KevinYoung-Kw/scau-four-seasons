# SPDX-License-Identifier: MIT
"""Read the author's per-part controls. Pose in glTF space before fitting the grade."""
import numpy as np
from scipy.spatial.transform import Rotation

# Both vehicle lanes, four side gates and the accordion stay open.
POSE = {'driveL':1,'driveR':1,'cycle1':1,'cycle2':1,'walk1':1,'walk2':1,
        'boothW':0,'boothE':0,'fold':1}

def pose(m):
    seen = {}
    slots = {}
    for node in m.gl['nodes']:
        e = node.get('extras',{})
        if 'axis' not in e:
            continue
        control = e['control']
        if control not in POSE or node['name'] in seen:
            raise ValueError('Unreviewed East Gate joint')
        step = POSE[control]-e['home']
        pivot = node['translation']
        if control=='fold':
            # The rig's home value describes its driver, not necessarily
            # its baked glTF transform. #32 was baked, the new core can
            # still be fully extended. Verify each signed pivot in place.
            base,dx = e['pivot_x'],e['slide']
            axis = e['axis']
            if axis not in ('Xslide','Scissor','Wheel') or POSE[control]!=1:
                raise ValueError('Unreviewed retractable barrier')
            if abs(pivot[0]-base)<1.e-5 and 'rotation' not in node:
                node['translation'] = [base+dx,*pivot[1:]]
                if axis!='Xslide':
                    node['rotation'] = Rotation.from_euler('z',-e['travel'],degrees=True).as_quat().tolist()
            elif abs(pivot[0]-base-dx)>1.e-5:
                raise ValueError('Partially baked accordion gate')
        elif step:
            # Blender (X,Y,Z) -> glTF (X,Z,-Y). Only pure, rigid pivots
            # may be opened this way. Never infer travel from a mesh name.
            if e['axis'] not in ('X','Y','Z') or 'rotation' in node or e['slide']:
                raise ValueError('Unexpected moving pivot')
            if e['axis']=='X' and control not in ('cycle1','cycle2'):
                raise ValueError('Unreviewed transverse drive')
            axis = {'X':'x', 'Y':'z', 'Z':'y'}[e['axis']]
            deg = e['travel']*step*(-1 if axis=='z' else 1)
            node['rotation'] = Rotation.from_euler(axis,deg,degrees=True).as_quat().tolist()
        seen[node['name']] = dict(control=control,channel=e['channel'],pivot=pivot,
                                  axis=e['axis'],angle=e['travel'],slide=e['slide'],home=e['home'])
        for i in node['children']:
            key=m.gl['nodes'][i]['name']
            if key in slots:raise ValueError('Ambiguous moving part')
            slots[key]=node['name']
    if len(seen)!=53 or {r['control'] for r in seen.values()}!=set(POSE):
        raise ValueError('Missing East Gate joint')
    return dict(pose=POSE,pivots=seen,space='source glTF'),slots

def category(group):
    if group in ('Turnstile','CycleAccess','SpeedHump','ExitSign') or group.startswith(('Walk','Cycle')):
        return 'Pedestrian'
    if group.startswith('DriveArm'):return 'Drive'
    if group.startswith('Fold'):return 'StainlessGate'
    if group.startswith('Takeaway'):return 'Rack'
    if group.startswith('Leaf') or group=='DoorJamb':return 'Doors'
    return group

def lane(group,x,offset):
    # Follow the previous motor island, leaving the two fixed outer
    # receivers next to the fence. Both arms stay full length.
    if group.startswith('DriveArm'):x+=offset
    elif group=='Drive':x[np.abs(x)<1]+=offset
