# SPDX-License-Identifier: GPL-3.0-only
"""Two plots of the model layers and the sampled road sections. Nothing in
the images is used as a texture or rendered background in the 3D asset."""
from base74 import *
from profiles import ls
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.font_manager import FontProperties
from matplotlib.colors import LinearSegmentedColormap,LightSource
from matplotlib.collections import PolyCollection,LineCollection
from matplotlib import patheffects as fx
import csv
fnt=next((a for a in [os.getenv('CJKFONT',''),'/System/Library/Fonts/Hiragino Sans GB.ttc','/System/Library/Fonts/STHeiti Medium.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc','C:/Windows/Fonts/msyh.ttc']if Path(a).is_file()),None)
cn=FontProperties(fname=fnt);plt.rcParams.update({'font.family':'DejaVu Sans','font.size':11,'axes.unicode_minus':False,'savefig.dpi':180})
paper='#faf9f5';ink='#162f2c';soft='#405d54';terr='#bb4e26';pine='#0b6555';blue='#306672';amber='#e08934'
def fig0():return plt.figure(figsize=(16,11.5),facecolor=paper)
def tx(fig,x,y,t,size=12,c=ink,ha='left',**kw):
 return fig.text(x,y,t,fontsize=size,color=c,fontproperties=cn,ha=ha,va='center',**kw)
def header(fig,key,title,desc):
 tx(fig,.045,.958,'华南农业大学   /   地形与校道',12,soft)
 tx(fig,.954,.958,'R74.4      /      '+key,12,soft,'right')
 tx(fig,.044,.899,title,25,ink)
 tx(fig,.954,.897,desc,12,soft,'right')
def drawmap(path,out):
 fig=fig0();header(fig,'01','五山的山岗与水岸','地表每隔 5 米画一条等高线，蓝色为水面，橙色为下页三段校道')
 ax=fig.add_axes([.044,.154,.912,.699])
 lim=(-1710,1710,-866,1132)
 a=np.load('model/final.npz')
 # Do not turn tunnel bottoms into gaps on the map. Ground above cover
 # comes from the same per-vertex upper surface used by the backfill.
 from geofields import soils
 _,z,_=soils(path)
 g=gaussian_filter(z,1.5)
 cmap=LinearSegmentedColormap.from_list('hill',['#658e80','#77a18b','#8fb39a','#b0c6a2','#ccd2ab','#e0d3ac','#dec398','#d5ab80','#ba895f','#a06448'])
 ls0=LightSource(azdeg=322,altdeg=50)
 relief=ls0.shade(g,cmap=cmap,vmin=12,vmax=55,dx=2,dy=2,vert_exag=1.38,blend_mode='overlay')
 inside=sh.contains_xy(domain,X,Y)
 relief[~inside,:3]=.31*relief[~inside,:3]+.69*np.array([.945,.937,.898])
 mask=paint(water);relief[mask,:3]=[.33,.59,.67]
 ax.imshow(relief,extent=(-1780,1780,-1010,1270),zorder=0)
 gg=np.ma.masked_where(~inside|mask,g)
 ax.contour(xs[::2],ys[::2],gg[::2,::2],levels=np.arange(10,61,5),linewidths=.44,colors='#584327',alpha=.36,zorder=1)
 bl=[np.array(q['xy']) for q in data['buildings'] if len(q['xy'])>2]
 ax.add_collection(PolyCollection(bl,facecolor='#504e43',lw=.2,edgecolor='#ffeac9',alpha=.46,zorder=1.4))
 for p in sh.get_parts(domain):ax.plot(*p.exterior.xy,color='#305c4e',lw=.74,alpha=.89,zorder=2)
 for q in read(A/'geo/streams.json'):
  xy=np.asarray(q['xy']);ax.plot(*xy.T,color='#488595',lw=2.65 if q['width_m']>5 else .72,zorder=2)
 def lineset(roads,c,lw,a):
  ax.add_collection(LineCollection(roads,linewidths=lw,alpha=a,color=c,zorder=2.4))
 roads0=[np.array(l.coords)for q,l in surface_lines(include_pass=True)]
 lineset(roads0,'#fcfbf6',.85,.95)
 express=[np.array(l.coords)for k,l in ls.items() if k not in (-107,-108,-109,-106,0)]
 lineset(express,'#776552',2.35,.72);lineset(express,'#fbf5e9',1.45,.95)
 def label(x,y,s,size=11,col=ink):
  a=ax.text(x,y,s,color=col,fontproperties=cn,fontsize=size,ha='center',va='center',zorder=5)
  a.set_path_effects([fx.withStroke(linewidth=3.5,foreground='#faf9f0',alpha=.95)])
 for x,y,s in [(-1190,347,'西湖'),(-1159,146,'教二'),(-1126,493,'西园饭堂'),(-484,235,'宁荫湖'),(-725,-191,'洪泽湖'),(-333,-259,'鄱阳湖'),(151,310,'昭阳湖'),(-651,96,'教三'),(-715,365,'原天文台'),(-697,-123,'红满堂'),(-496,-186,'行政楼'),(-495,21,'图书馆'),(-218,103,'嵩山'),(-121,-570,'茶山牌坊门'),(410,-488,'紫荆桥'),(96,-533,'综合体育馆'),(719,-620,'教四'),(63,-225,'树木园'),(705,368,'教五'),(1262,492,'启林北'),(843,188,'启林南'),(1290,132,'试验田'),(-1230,627,'华山'),(-593,-488,'老宿舍')]:
  label(x,y,s,10.8 if len(s)<5 else 10.3)
 for i,x,y,s in [(188244789,96,542,'A  燕山路'),(188244805,-82,763,'B  玉泉北路'),(852603758,1281,-568,'C  泰山二路')]:
  xy=np.array(ids[i]['xy'])
  ax.plot(*xy.T,color='#fff4d9',lw=4.8,zorder=3);ax.plot(*xy.T,color=terr,lw=2.65,zorder=4,solid_capstyle='round')
  label(x,y,s,11.5,'#8f320f')
 ax.annotate('',xy=(-1526,810),xytext=(-1526,709),arrowprops=dict(arrowstyle='-|>',color=ink,lw=1.5,mutation_scale=17))
 label(-1526,848,'北',10)
 for lo,hi,c in [(-1500,-1250,ink),(-1250,-1000,paper)]:ax.fill_between([lo,hi],[-707]*2,[-721]*2,fc=c,ec=ink,lw=.7,zorder=6)
 for x,k in [(-1500,'0'),(-1250,'250'),(-1000,'500 m')]:label(x,-674,k,9.4)
 ax.set(xlim=lim[:2],ylim=lim[2:]);ax.set_aspect('equal');ax.axis('off')
 cb=fig.add_axes([.046,.107,.319,.013]);cb.imshow(np.linspace(0,1,500)[None,:],cmap=cmap,aspect='auto',extent=(12,55,0,.7))
 cb.set_yticks([]);cb.set_xticks([12,20,30,40,50,55]);cb.tick_params(colors=soft,length=0,labelsize=9,pad=4);cb.spines[:].set_visible(False)
 tx(fig,.392,.111,'模型地表标高估计（米）',11)
 tx(fig,.950,.111,'深灰为建筑轮廓，浅色为校道与桥面。校界外淡化显示。',11,soft,'right')
 tx(fig,.045,.045,'山地趋势由 GEDTM30 与 Copernicus GLO-30 提供，局部依据校建图与场坪关系拟合。图示范围为模型主区，不能用于工程测量。',10,soft)
 tx(fig,.954,.045,'© OpenStreetMap contributors',10,soft,'right')
 fig.savefig(out/'01 五山地形与校道.png',dpi=172);plt.close()
def charts(path,out):
 f=np.load(path/'driveqa.npz')
 meta=list(csv.reader(open(path/'路面复测_drive.csv',encoding='utf-8-sig')))[1:]
 fig=fig0();header(fig,'02','纵向有起伏，横向留小坡','同一位置、同一朝向取样。两侧采样点间距为名义路宽的 78%。')
 tx(fig,.046,.824,'沿着道路看高低',15,ink);tx(fig,.502,.824,'模型标高估计（米）',10,soft,'right')
 tx(fig,.572,.824,'同一断面看左右',15,ink);tx(fig,.950,.824,'左右高差的绝对值（米）',10,soft,'right')
 for r,(i,tag) in enumerate([(188244789,'A   燕山路'),(188244805,'B   玉泉北路'),(852603758,'C   泰山二路')]):
  j=np.array([e for e,row in enumerate(meta)if row[0]==str(i)and f['same'][e]])
  way=np.array([float(meta[k][20])for k in j]);way-=way[0]
  a=f['old'][j];b=f['new'][j]
  lo=way[0];hi=way[-1];y=.603-r*.225
  tx(fig,.046,y+.176,tag,12.5,ink)
  tx(fig,.503,y+.176,'路中最高与最低相差 %.1f 米'%np.ptp(b[:,6]),11,pine,'right')
  tx(fig,.573,y+.176,'%d 个配对断面'%len(j),11,soft)
  tx(fig,.954,y+.176,'最大左右高差  %.2f 米 → %.1f 厘米'%(a[:,0].max(),100*b[:,0].max()),11,terr,'right')
  for panel in [0,1]:
   ax=fig.add_axes(([.083,y,.417,.137]if not panel else[.604,y,.345,.137]),facecolor=paper)
   for side in ['top','right','left']:ax.spines[side].set_visible(False)
   ax.spines['bottom'].set_color('#becbc4');ax.tick_params(length=0,labelsize=9,colors=soft,pad=5)
   ax.grid(axis='y',lw=.7,color='#d8ded5');ax.set_axisbelow(True)
   if panel==0:
    oldh=a[:,6]+30.;newh=b[:,6]+30.
    top=np.ceil(max(oldh.max(),newh.max())+1);bottom=np.floor(min(newh.min(),oldh.min())-1)
   else:
    oldh=a[:,0];newh=b[:,0];bottom=0;top=[2.8,1.9,.22][r]
   ax.plot(way,oldh,color='#b86240',lw=1.35,alpha=.85)
   ax.plot(way,newh,color=pine,lw=2.1)
   if not panel:
    ax.scatter([lo,hi],newh[[0,-1]],s=19,c=pine,clip_on=False)
   step=[50,100,30][r]
   xt=np.arange(0,hi+1,step)
   ax.set_xticks(xt);ax.set_xlim(lo-1,hi+1);ax.set_ylim(bottom,top);ax.yaxis.set_major_locator(matplotlib.ticker.MaxNLocator(nbins=4))
 tx(fig,.046,.085,'橘线    原工程 R60.1',11.6,'#a15028')
 tx(fig,.265,.085,'绿线    修订工程 R74.4',11.6,pine)
 tx(fig,.95,.085,'横轴为从第一个采样点起的沿线距离（米）。三段均保留实际长度，纵轴分别取值。',10,soft,'right')
 tx(fig,.046,.039,'数据直接读取保存后的道路网格。图内旧值和新值用相同局部高度原点换算。左右高差反映模型横倾，无法代表真实海拔误差。',10,soft)
 tx(fig,.954,.039,'© OpenStreetMap contributors',10,soft,'right')
 fig.savefig(out/'02 三条校道纵横剖面.png',dpi=172);plt.close()
if __name__=='__main__':
 path=Path(sys.argv[1]);out=Path(sys.argv[2]);out.mkdir(exist_ok=True,parents=True)
 drawmap(path,out);charts(path,out)
