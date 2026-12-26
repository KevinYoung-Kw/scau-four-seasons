# SPDX-License-Identifier: MIT
"""Sample CMU Graphics Lab motion capture in metres, in a horizontal actor frame.
Motions retain their original terms. See next/data/README.md.
The data used in this project was obtained from mocap.cs.cmu.edu.
The database was created with funding from NSF EIA-0196217.
"""
from pathlib import Path
import sys, re, json, hashlib, subprocess
import numpy as np
from scipy.spatial.transform import Rotation

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / 'local/v15/cmu'
OUTPUT = ROOT / 'local/v15/rebind/performances.json'
MIRROR = 'https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/09a07f54f3bbb58797325f009282d0b2048a2871/data'
DIGEST = {
    '69_16':'a4c6eb92819e35f052ee9180f238e72d4dcc6b58e455d8e7e1e15b70275e3d54',
    '69_18':'aca4dc92e5bf4b72c3b60d0208e4c5b54708d487031f4147d9fb59f57a9420c8',
    '143_02':'c816373e42cfcc411d2eac4a70e163fe76289bfec46fe98a58e033030f612d82',
    '143_03':'ee21e8d2092a2d3711bd130a78ca442872afde2e33c3301c9526141f6c8599c1',
    '01_12':'90f247374acd8f39b2fd41fa6da689f1180600825347e5e7c3e133434c6c07e5',
    '127_21':'bddfbe55a055d8e793e9bc23a2b0b3b40170a58224aa9a966eb1c6c8900b1449',
    '16_21':'fa1ac84e2efca453c4cd002b0d908f1e6c1fab4aa237898ac3ee5c80efdddd0e',
    '16_35':'d20d54a9ccebd7aaf4aa6c4d7662c4905d47009401895de216a914edecf287be',
    '16_45':'6c179f799f3b2f766ce41cf962caaae08d9342ce73fc32fbc15648bf6589e872',
    '136_09':'f958ad4cfc516b025da94eb1085b7ded2f34e0fad2c0520fb554a29794b28c33',
    '136_25':'19a2857ef6f7301069a4c425811186c2f2e777bf84d1398d38161b40bf54fb1b',
    '141_16':'d428d2c4fa8873d077537567ad32c95b9687a479a10522d314b203fddea37daf',
    '13_39':'1810dec74cf72839042dde67425c53773c910803415e945f3ffd747a55a8ee78',
    '16_03':'6cab2d9485e5c449670bbbf7fdd184b6eabf5cc461ef766811b3d4bd89ae3a25',
    '75_17':'8c5e8670d4eaa6d228a5f58f64203c2a89f91b1c56a8024e471b256231d78380',
    '13_30':'00d597df6c2aae9a16b5261c40907c169d95f7810f244ac0738b021adbca84d4',
    '10_01':'eae9408ca4e979439700a537ab488e95dfef6b9804936af792c6daafd1ad497d',
    '141_31':'93976d8d998bc88d1bbdf1e65d7416e2d054029dd3ff83545f9433e12025866b',
    '141_33':'46f9cb8efecbe4ed071df093e20dcaeb9b82fa8d14cfcfaa91079cfcd921bb54',
    '136_11':'8c8880998ff96a272e0b90e849fa2343d327cc5165efc7fbbf3388136e7c6706',
}


# Production path. Compare the legacy BVH hierarchy with the original ASF.
sys.path.insert(0, str(ROOT))
from scripts.avatar import capture

def read_asf(tag):
    files=[tag.split('_')[0]+'.asf',tag+'.amc']
    capture.source(CACHE,True,{f:capture.DIGESTS[f] for f in files})
    d=capture.decode(CACHE,tag)
    q={k:d[n] for k,n in zip(('root','spine','chest','upperChest','neck','head','crown'),
                                ('root','lowerback','upperback','thorax','lowerneck','upperneck','head'))}
    for s in ['left','right']:
        for k,n in zip(('Hip','Knee','Ankle','Ball','Toe','Shoulder','Elbow','Wrist','Hand','Finger','Thumb'),
                       ('hipjoint','femur','tibia','foot','toes','clavicle','humerus','wrist','hand','fingers','thumb')):
            q[s+k]=d[s[0]+n]
    return q

def bind_offsets(subject):
    filename=subject+'.asf'
    if filename not in capture.DIGESTS:
        return {}
    capture.source(CACHE,True,{filename:capture.DIGESTS[filename]})
    text=(CACHE/filename).read_text()
    offsets={}
    for block in re.findall(r'\bbegin\b(.*?)\bend\b',text.split(':hierarchy')[0],re.S):
        fields={line.split()[0]:line.split()[1:] for line in block.splitlines() if line.strip()}
        offsets[fields['name'][0]]=np.array(fields['direction'],float)*float(fields['length'][0])
    return offsets

def restore_bvh(tag,q,nodes,rot):
    # In the Hahne export Spine1->Neck and Hand->FingerBase are zero
    # length. Restore the translation at the correct rotated parent.
    # Without an ASF, use neighbouring thoracic length and half the
    # forearm. Do not treat the helper fingers as captured articulation.
    offsets=bind_offsets(tag.split('_')[0])
    thorax=rot['Spine1']@offsets.get('thorax',nodes['Spine1']['offset'])
    for k in ('neck','head','crown'): q[k]+=thorax
    q['upperChest']=q['chest']+thorax
    for s in ['Left','Right']:
        side=s.lower()
        wrist=rot[s+'Hand']@offsets.get(side[0]+'wrist',nodes[s+'Hand']['offset']*.5)
        for k in ('Shoulder','Elbow','Wrist','Hand','Finger','Thumb'):
            q[side+k]+=thorax
        for k in ('Wrist','Hand','Finger','Thumb'):
            q[side+k]+=wrist

def read_bvh(tag,restore=True):
    """Bruce Hahne's BVH conversion. Child offsets and root use CMU ASF units."""
    file = CACHE / (tag + '.bvh')
    url = f"{MIRROR}/{int(tag.split('_')[0]):03d}/{tag}.bvh"
    if file.exists():
        data = file.read_bytes()
    else:
        data = subprocess.check_output(['curl','-fsS','--max-time','60',url])
    if hashlib.sha256(data).hexdigest() != DIGEST[tag]:
        raise ValueError('Unknown source: ' + tag)
    if not file.exists():
        CACHE.mkdir(parents=True,exist_ok=True)
        file.write_bytes(data)
    hierarchy, motion = data.decode().split('MOTION')
    nodes, stack = {}, []
    for line in hierarchy.splitlines():
        fields = line.split()
        if not fields: continue
        if fields[0] in ('ROOT','JOINT','End'):
            parent = stack[-1] if stack else None
            name = fields[1] if fields[0]!='End' else parent+'End'
            nodes[name] = {'parent':parent,'channels':[]}
            stack.append(name)
        elif fields[0]=='}': stack.pop()
        elif fields[0]=='OFFSET': nodes[name]['offset'] = np.array(fields[1:],float)
        elif fields[0]=='CHANNELS': nodes[name]['channels']=fields[2:]
    count = int(re.search(r'Frames:\s*(\d+)',motion)[1])
    header = re.search(r'Frame Time:\s*([\d.]+)',motion)
    assert abs(float(header[1])*120-1)<.0001
    values = np.fromstring(motion[header.end():],sep=' ').reshape(count,-1)
    pos, rot, start = {}, {}, 0
    for name,node in nodes.items():
        p = node['parent']
        chan = node['channels']
        end = start+len(chan)
        r = Rotation.from_euler(''.join(c[0] for c in chan[-3:]),values[:,end-3:end],degrees=True).as_matrix() if chan else np.eye(3)
        if p:
            pos[name] = pos[p] + rot[p] @ node['offset']
            rot[name] = rot[p] @ r
        else:
            pos[name] = values[:,:3]
            rot[name] = r
        start=end
    assert start==values.shape[1]
    q = {'root':pos['Hips'],'spine':pos['Spine'],'chest':pos['Spine1'],
         'upperChest':(pos['LeftArm']+pos['RightArm'])/2,'neck':pos['Neck1'],
         'head':pos['Head'],'crown':pos['HeadEnd']}
    for s in ('Left','Right'):
        for target,src in [('Hip','UpLeg'),('Knee','Leg'),('Ankle','Foot'),('Ball','ToeBase'),
                           ('Toe','ToeBaseEnd'),('Shoulder','Arm'),('Elbow','ForeArm'),
                           ('Wrist','Hand'),('Hand','HandIndex1'),('Finger','HandIndex1End'),('Thumb','ThumbEnd')]:
            q[s.lower()+target]=pos[(s if target!='Thumb' else s[0])+src]
    if restore: restore_bvh(tag,q,nodes,rot)
    return {k:v*(.0254/.45) for k,v in q.items()}

def actor_space(q,start,stop):
    up=np.array([0.,1.,0.])
    left=(q['leftHip']-q['rightHip'])[start:stop].mean(axis=0)
    left[1]=0.
    left/=np.linalg.norm(left)
    axes=np.stack([left,up,np.cross(left,up)],axis=1)
    return {k:np.einsum("ij,jk->ik",v,axes) for k,v in q.items()}

CLIMB='Move_climb_up_1_m'
PACK='https://github.com/Kinemiq/free-game-animations/releases/download/v1.0/KinemIQ_Free_Animations_CC0_GLB.zip'
GLB_SHA='80ac0c8d4f513e4ba2ec0b3713232f2357bdd5bb23b92c69a82bdb961b404d9c'

def read_climb():
    """Quaternius via KinemIQ, CC0 1.0. This clip is animated, not CMU."""
    import io, zipfile
    file=CACHE/(CLIMB+'.glb')
    if not file.exists():
        pack=subprocess.check_output(['curl','--proto','=https','-fsSL','--max-time','90',PACK])
        data=zipfile.ZipFile(io.BytesIO(pack)).read('GLB/'+file.name)
    else: data=file.read_bytes()
    if hashlib.sha256(data).hexdigest()!=GLB_SHA: raise ValueError('Unknown advance clip')
    if not file.exists(): file.write_bytes(data)
    return sample_glb(data,np.arange(77)/120)

def sample_glb(data,times=None):
    import struct
    from scipy.spatial.transform import Slerp
    n=struct.unpack_from('<I',data,12)[0]
    g=json.loads(data[20:20+n])
    def array(i):
        a=g['accessors'][i]
        assert a['componentType']==5126
        v=g['bufferViews'][a['bufferView']]
        return np.frombuffer(data,dtype='<f4',offset=n+28+v['byteOffset'],count=v['byteLength']//4).reshape(a['count'],-1)
    anim=g['animations'][0]
    if times is None:
        times=array(anim['samplers'][0]['input']).ravel()
        assert np.allclose(times*60,np.arange(len(times)))
    samples={}
    for channel in anim['channels']:
        sampler=anim['samplers'][channel['sampler']]
        t=array(sampler['input']).ravel()
        values=array(sampler['output'])
        path=channel['target']['path']
        if path=='rotation':
            value=Slerp(t,Rotation.from_quat(values))(np.clip(times,t[0],t[-1])).as_matrix()
        else:
            assert path=='translation'
            value=np.column_stack([np.interp(times,t,v) for v in values.T])
        samples[channel['target']['node'],path]=value
    pos={}
    def visit(i,p,r):
        node=g['nodes'][i]
        m=samples.get((i,'rotation'),Rotation.from_quat(node.get('rotation',[0,0,0,1])).as_matrix())
        x=samples.get((i,'translation'),np.array(node.get('translation',[0.,0.,0.])))
        world=p+np.einsum('nij,nj->ni',r,np.broadcast_to(x,p.shape))
        rot=r@m
        assert np.allclose(node.get('scale',[1,1,1]),1)
        pos[node['name']]=world
        if node['name']=='Head': pos['head_leaf']=world+rot@np.array([0.,.19,0.])
        for child in node.get('children',[]): visit(child,world,rot)
    visit(g['scenes'][0]['nodes'][0],np.zeros((len(times),3)),np.tile(np.eye(3),(len(times),1,1)))
    q={k:pos[n] for k,n in zip(('root','spine','chest','upperChest','neck','head','crown'),
                                 ('pelvis','spine_01','spine_02','spine_03','neck_01','Head','head_leaf'))}
    for s in ['left','right']:
        for k,n in zip(('Hip','Knee','Ankle','Ball','Toe','Shoulder','Elbow','Wrist','Hand','Finger','Thumb'),
                       ('thigh','calf','foot','ball','ball_leaf','upperarm','lowerarm','hand','middle_01','middle_04_leaf','thumb_04_leaf')):
            q[s+k]=pos[n+'_'+s[0]]
    return q


# Quaternius CC0 skeleton with YaojieShen / CodePawl Apache-2.0 capture.
# These use the GLB's 60 Hz frame numbers, end exclusive. The CMU bar
# suspension below uses the source BVH at 120 Hz.
PARK_DIR=CACHE.parent/'parkour'
PARK_REF='https://huggingface.co/datasets/codepawl/parkour-mocap-glb/resolve/9a980d2a29351de85a5cacc91ca3705257e25a71/'
PARK_SHA={
    'box-vault-high-036':'616bfeb7213c829bcabd93dd563e5841ec90c06354de5893efa454c0291fed97',
    'trapezoid-vault-high-061':'b3f6ac493c77d828ca896544c2ce299a63c6e15d0baec519a4d204dba17cc57c',
    'trapezoid-slope-073':'4c0ea5c57b6eb0c13708a2990e9889ab78ccb8b4417d027057de1747ef2b4ec5',
    'box-vault-high-wide-115':'01f8cbb772ba92ed32d4d136d861625a366643dc9630db32a0cfa2d79de37a43',
}
TRAVERSAL={
    'runVault':('trapezoid-vault-high-061',384,487,0,False),
    'standVault':('box-vault-high-036',188,297,0,False),
    'stepVault':('box-vault-high-wide-115',314,421,0,False),
    'rampClimb':('trapezoid-slope-073',316,433,0,False),
    'barHang':('01_12',408,480,0,False),
}
# Height and top interval in forward metres from the footprint centre.
# Measured from the original 5 cm terrain grid (revision a5424078).
# barHang is the short backwards swing on a playground bar, not a wall.
LEDGE={
    'runVault':(.855,-.1,.1),
    'standVault':(.825,-.25,.25),
    'stepVault':(.992,-.325,.325),
    'rampClimb':(.875,-.125,.875),
    'barHang':(1.732,0,0),
}

def park_file(name,url,sha):
    path=PARK_DIR/name
    if not path.exists():
        data=subprocess.check_output(['curl','--proto','=https','-fsSL','--max-time','45',url])
    else:
        data=path.read_bytes()
    if hashlib.sha256(data).hexdigest()!=sha:
        raise ValueError('Unexpected parkour source '+name)
    if not path.exists():
        PARK_DIR.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)
    return data

def park_notice(out):
    notices=park_file('LICENSES.md',PARK_REF+'LICENSES.md',
                      '92a328016efa34c82392d1890ab0d28b06327e982e786e2e03c99867b9dab1c4')
    terms=park_file('Apache-2.0.txt','https://www.apache.org/licenses/LICENSE-2.0.txt',
                    'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30')
    credit=(
        'Traversal motion data\n\n'
        'runVault, standVault, stepVault, rampClimb: hhtools Parkour Mocap by YaojieShen.\n'
        'Packaged and retargeted to the Quaternius rig by CodePawl.\n'
        'https://huggingface.co/datasets/codepawl/parkour-mocap-glb\n'
        'Changes by this project: selected frame ranges, measured virtual joint positions,\n'
        'changed axes, derived heel and head points, extracted linear motion, annotated events.\n'
        'The Apache terms below apply to these four clips. The excluded character mesh is not included.\n\n'
        'barHang: CMU Graphics Lab Motion Capture Database, subject 01 take 12.\n'
        'The data used in this project was obtained from mocap.cs.cmu.edu.\n'
        'The database was created with funding from NSF EIA-0196217.\n'
        'BVH conversion by Bruce Hahne. See https://mocap.cs.cmu.edu/faqs.php for terms.\n\n')
    out.with_name('traversal-NOTICE.txt').write_text(credit+notices.decode()+'\n'+terms.decode())

def traversal_meta(name,tag,start,end,offset,delta,frames,keys):
    height,near,far=LEDGE[name]
    if tag in PARK_SHA:
        data=park_file('metadata.jsonl',PARK_REF+'metadata.jsonl',
                       '22efd092d1641a9c10b76f3371bcb699be1089775d1b07ef0cf35f499c408530')
        row=next(x for x in map(json.loads,data.decode().splitlines()) if x['id']==tag)
        assert row['contact_ok'] and row['fps']==60 and abs(row['obstacle_height_m']-height)<.002
        spans=[(key,max(0,round(a*60)-start),min(end-start,round(b*60)-start))
               for key,a,b in row['contacts'] if round(a*60)<end and round(b*60)>start]
    else:
        spans=[(side+'_hand',0,len(frames)) for side in ('left','right')]
    # Reconstruct the actor in obstacle space by adding offset + i/N * delta
    # to all frame points. Contact spans are end-exclusive. Anchors are
    # median joint locations, NOT a guarantee that the final skin is planted.
    contacts=[]
    for key,a,b in spans:
        side,part=key.split('_')
        bone=side+('Hand' if part=='hand' and tag in PARK_SHA else 'Wrist' if part=='hand' else 'Ball')
        points=frames[a:b,keys.index(bone)]+offset+np.arange(a,b)[:,None]/len(frames)*delta
        anchor=np.median(points,axis=0)
        deviation=np.linalg.norm(points-anchor,axis=1).max()
        contacts.append(dict(joint=bone,fromFrame=a,toFrame=b,anchor=anchor.round(5).tolist(),
                             maxDeviation=round(float(deviation),5)))
    return dict(sourceRate=60 if tag in PARK_SHA else 120,contacts=contacts,
                height=height,topRange=[near,far],offset=offset.round(6).tolist(),
                delta=delta.round(6).tolist())


# Source indexing is zero based, in the 120 Hz database. Intervals end on
# the next same-foot contact. Run starts on the right, so advance half a cycle.
LEGACY = {
    'walk':('16_21',36,152,0,True),
    'jog':('16_35',3,99,0,True),
    'run':('16_45',10,96,43,True),
    'low':('136_09',590,738,0,True),
    'rest':('136_25',64,170,0,True),
    'wave':('141_16',2,262,0,False),
}

TRANSITIONS={
    'lower':('136_09',108,206,0,False),
    'launch':('143_03',108,204,0,False),
    'halt':('143_02',52,138,0,False),
    'pivotL':('69_16',202,392,0,False),
    'pivotR':('69_18',318,468,0,False),
}
TAKES = {
    **TRANSITIONS,
    **LEGACY,
    # Run Jump Stop Run: trim before the stop and blend out on right stance.
    'leap':('127_21',32,152,0,False),
    'jump':('13_39',2,334,0,False),
    'crouch':('13_30',1438,1690,0,False),
    'sit':('75_17',14,324,0,False),
    'kick':('10_01',544,662,0,False),
    'climb':(CLIMB,0,76,0,False),
}
# Event indices on the output timeline at 60 Hz. These mark the visual
# action for time remapping. Actual contacts are resolved by the game.
EVENTS={
    'lower':dict(stand=0,mid=19,low=42,settled=48),
    'launch':dict(rightLift=12,rightPlant=27,leftLift=29,leftPlant=42),
    'halt':dict(leftLift=2,rightPlant=8,rightLift=12,leftPlant=17,rightSet=20,settled=39),
    'pivotL':dict(leftLift=11,leftPlant=45,rightLift=64,rightPlant=85),
    'pivotR':dict(rightLift=3,rightPlant=33,leftLift=52,leftPlant=65),
    'runVault':dict(plant=30,takeoff=33,hand=38,release=51,apex=56,land=79,absorb=89),
    'standVault':dict(compress=29,takeoff=33,hand=36,release=57,apex=58,land=82,absorb=94),
    'stepVault':dict(plant=3,takeoff=13,hand=21,step=35,apex=37,release=80,land=83),
    'rampClimb':dict(plant=21,push=33,hand=35,release=59,step=59,top=85,settled=110),
    'barHang':dict(grip=0,swing=18),
    # Left foot pushes, right knee drives and right foot lands. clearStart to
    # clearEnd has both soles above 30 cm in source scale, not a collision test.
    'leap':dict(plant=8,compress=12,takeoff=22,knee=22,clearStart=29,apex=34,clearEnd=42,land=50,absorb=55),
    'jump':dict(compress=62,takeoff=81,apex=96,land=111,absorb=122),
    'crouch':dict(low=64),
    'sit':dict(down=43,seated=63,rise=113),
    'kick':dict(plant=16,windup=18,strike=27,follow=36),
    'climb':dict(push=0,hand=12,step=14,top=34),
    'wave':dict(peak=30,relax=96),
}

def unit(v):
    return v/np.maximum(1e-10,np.linalg.norm(v,axis=1,keepdims=True))

def transition_space(name,q,start,end):
    """The game owns horizontal transport and yaw. Preserve articulated motion."""
    from scipy.ndimage import gaussian_filter1d
    root=q['root']
    meta=dict(sourceRate=120)
    if name in ('launch','halt'):
        # A constant-speed subtraction leaves 40 cm of artificial recoil
        # in a start. Extract the actual longitudinal trajectory instead.
        axis=root[end-2]-root[start]
        axis[1]=0.
        axis/=np.linalg.norm(axis)
        distance=(root-root[start])@axis
        path=gaussian_filter1d(distance,4.)
        path-=path[start]
        q={k:v-path[:,None]*axis for k,v in q.items()}
        meta['travelM']=path[start:end:2].round(6).tolist()
    if name in ('pivotL','pivotR'):
        # Rotate about the actor, never about the motion lab origin. Retain
        # the shoulder lead and the independent orientations of both shoes.
        line=q['leftHip']-q['rightHip']
        heading=np.unwrap(np.arctan2(-line[:,2],line[:,0]))
        yaw=gaussian_filter1d(heading,4.)
        inv=Rotation.from_euler('y',-yaw).as_matrix()
        baseline=np.linspace(root[start],root[end-2],end-start-1)
        centre=np.pad(baseline,((start,len(root)-end+1),(0,0)),mode='edge')*[1.,0.,1.]
        q={k:np.einsum('nij,nj->ni',inv,v-centre) for k,v in q.items()}
        meta['yawRad']=(yaw[start:end:2]-yaw[start]).round(6).tolist()
    return q,meta

def prepare(name,choice,legacy=False):
    tag,start,end,advance,loop=choice
    park=tag in PARK_SHA
    source_rate=60 if park else 120
    if park:
        filename=tag+'_motion.glb'; sha=PARK_SHA[tag]
        data=park_file(filename,PARK_REF+'motion/'+tag+'/'+filename,sha)
        points=sample_glb(data)
    elif legacy:
        points=read_bvh(tag,False)
        filename=tag+'.bvh'; sha=DIGEST[tag]
    elif tag+'.amc' in capture.DIGESTS:
        points=read_asf(tag)
        filename=tag+'.amc'; sha=capture.DIGESTS[filename]
    elif tag==CLIMB:
        points=read_climb()
        filename=tag+'.glb'; sha=GLB_SHA
    else:
        points=read_bvh(tag)
        filename=tag+'.bvh'; sha=DIGEST[tag]
    if park:
        # +X travel in the GLB, +Z travel and +X anatomical left here.
        q={k:v[:,[2,1,0]]*[-1,1,1] for k,v in points.items()}
    else:
        q=actor_space(points,start,end)
    extra={}
    if name in TRANSITIONS:
        q,extra=transition_space(name,q,start,end)
    if name=='barHang':
        grip=(q['leftWrist'][start:end]+q['rightWrist'][start:end]).mean(axis=0)*[.5,0.,.5]
        q={k:v-grip for k,v in q.items()}
    count=end-start
    assert count%(source_rate//60)==0 and end<len(q['root'])
    # The source has no heel marker. Estimate from the ankle-metatarsal
    # direction using its pitch in low support as the sole calibration.
    keys=['root','spine','chest','upperChest','neck','head','crown']
    for s in ['left','right']:
        keys += [s+k for k in ('Hip','Knee','Ankle','Heel','Ball','Toe','Shoulder','Elbow','Wrist','Hand','Finger','Thumb')]
        a,b=q[s+'Ankle'],q[s+'Ball']
        d=unit(b-a)
        flat=unit(d*np.array([1,0,1]))
        pitch=np.arcsin(np.clip(d[:,1],-1,1))
        support=a[start:end,1]<=np.quantile(a[start:end,1],.20)
        theta=pitch-np.median(pitch[start:end][support])
        forward=flat*np.cos(theta[:,None])+np.sin(theta[:,None])*np.array([0,1,0])
        vertical=np.cos(theta[:,None])*np.array([0,1,0])-flat*np.sin(theta[:,None])
        q[s+'Heel']=a-.056*forward-.074*vertical
    frames=np.stack([q[k][start:end+1] for k in keys],axis=1)
    root=frames[:,0]
    delta=(root[-1]-root[0])*np.array([1.,0.,1.])
    if not park and name not in ['walk','jog','run','low','leap','kick','climb','back','side','lowBack']: delta[:]=0
    frames-=np.linspace(0.,1.,count+1)[:,None,None]*delta
    offset=frames[:-1,0].mean(axis=0)*np.array([1.,0.,1.])
    frames-=offset
    supports=[keys.index(s+k) for s in ('left','right') for k in ('Heel','Ball','Toe')]
    floor=np.quantile(frames[:,supports,1].min(axis=1),.02)
    if name=='climb': floor=frames[0,supports,1].min()
    if name in TRAVERSAL: floor=0.
    frames[:,:,1]-=floor
    # 120 Hz to 60 Hz, including the source-frame offset for a left strike.
    idx=(np.arange(0,count,source_rate//60)+advance)%count
    frames=frames[idx]
    if not np.isfinite(frames).all(): raise ValueError('Invalid point')
    stride=float(np.linalg.norm(delta))
    duration=count/source_rate
    if name in TRANSITIONS:
        # First and last exposed samples of a non-loop are (N-1)/rate apart.
        duration=(len(frames)-1)/60
        if 'travelM' in extra: stride=extra['travelM'][-1]
        assert all(0<=i<len(frames) for i in EVENTS[name].values())
    print(name,len(frames),'stride',round(stride,4),'speed',round(stride/duration,3),'left/right ankle at frame 0',frames[0,[9,21]].round(3))
    meta=traversal_meta(name,tag,start,end,offset,delta,frames,keys) if name in TRAVERSAL else {}
    return dict(rate=60,keys=keys,duration=duration,stride=round(stride,6),loop=loop,
                source=tag,sourceFile=filename,sha256=sha,sourceRange=[start,end],
                events=EVENTS.get(name,{}),license='Apache-2.0' if park else 'CC0-1.0' if tag==CLIMB else 'LicenseRef-CMU-Mocap',
                **meta,**extra,phaseOffset=advance,frames=frames.round(5).reshape(len(frames),-1).tolist())


def verify():
    for tag in ['16_21','16_35','16_45','136_09','136_25','141_31','141_33','136_11']:
        bvh=read_bvh(tag)
        original=read_asf(tag)
        errors={k:np.linalg.norm(original[k]-bvh[k][1:],axis=1) for k in original}
        high=max(np.max(values) for values in errors.values())
        print(tag,'max point error, millimetres',round(high*1000,6))
        if high>1e-5: raise ValueError('Retarget mismatch: '+tag)

def main():
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--legacy',action='store_true',help='Rebuild the six uncorrected BVH clips separately')
    parser.add_argument('--verify',action='store_true',help='Cross-check restored BVH FK against 120 Hz ASF originals')
    parser.add_argument('--traversal',action='store_true',help='Export optional parkour clips and attribution separately')
    opts=parser.parse_args()
    if opts.verify:
        verify()
        return
    out=OUTPUT.with_name('performances-bvh.json') if opts.legacy else OUTPUT
    out.parent.mkdir(exist_ok=True,parents=True)
    takes=LEGACY if opts.legacy else TAKES
    if opts.traversal:
        if opts.legacy: parser.error('Use --legacy and --traversal separately')
        takes=TRAVERSAL
        out=OUTPUT.with_name('traversal.json')
        park_notice(out)
    result={k:prepare(k,v,opts.legacy) for k,v in takes.items()}
    temp=out.with_suffix('.part')
    temp.write_text(json.dumps(result,separators=(',',':'),allow_nan=False))
    temp.replace(out)

if __name__=='__main__': main()
