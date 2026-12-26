# SPDX-License-Identifier: GPL-3.0-only
"""TS-013 东区运动场北侧运动带（及周边围网/围墙/排水沟）坐标、尺寸与核验参数。

空间配准依据：
- 田径场：OSM 865195424 / 205495157 与 fields.track() 生成参数（直段半长 42.195 m，外灰圈半径 47.50 m）
- 北侧三块篮球场：OSM 865195428 / 865195429 / 865195430
- 泰山区运动场校园围墙轮廓：OSM 865195423
- 实拍依据：东区运动场 7 张高清照片（1797922998664–747.jpg）与 169 秒现场步行视频（VID_20261223_173916.mp4）
"""
from __future__ import annotations
import math

ORIGIN_X = 632.0
ORIGIN_Y = -270.0
# 对齐 R74.4 / R79 东区运动场世界高程基准（与 TS-008 西看台 Z_BASE=6.350 m、既有跑道面 6.475 m 一致）
Z_BASE = 6.350
TERRAIN_PAD_Z = 6.286
Z_GROUND = Z_BASE + 0.080    # 6.430 m（灰蓝缓冲带顶面 6.462 m，齐平跑道外圈）
Z_PAD_TOP = Z_BASE + 0.125   # 6.475 m（亮蓝健身带顶面，齐平塑胶跑道完成面）
YAW = 0.0041

# ---------------------------------------------------------------------------
# 1. 共享球场与运动场围墙 OSM 锚点（仅作对齐基准，不修改主跑道几何）
# ---------------------------------------------------------------------------
COURT_REFS = (865195428, 865195429, 865195430)
COURT_APRON_X_WEST, COURT_APRON_X_EAST = 603.01, 661.23
COURT_APRON_Y_SOUTH, COURT_APRON_Y_NORTH = -263.61, -235.16

# 球场铁丝网围栏（紧贴三块球场红色外铺地边缘外侧）
FENCE_X_WEST = 602.72
FENCE_X_EAST = 661.58
FENCE_Y_SOUTH = -263.84
FENCE_Y_NORTH = -234.92  # 仅作东/西围网北端收口，北侧为排水沟+树带+校园围墙
FENCE_HEIGHT_M = 3.45

# 西南入口双扇对开门（位于南侧围网最西段，紧邻西南角）与蓝色管理牌
GATE_X0 = 604.20
GATE_X1 = 607.00
GATE_WIDTH_M = GATE_X1 - GATE_X0
GATE_HEIGHT_M = 2.18
SIGN_CENTER_X = 608.10

# 球场北侧下凹排水沟（紧贴北红铺地边缘 y = -235.16 外侧）
NORTH_DRAIN_Y = -234.84
NORTH_DRAIN_WIDTH_M = 0.46

# 泰山区运动场校园围墙 OSM 865195423 局部角点（西斜段 -> 西北角 -> 北直段 -> 东北切角 -> 东直段）
WALL_NW_CORNER = (587.91, -230.93)
WALL_NE_CORNER = (665.03, -230.49)
WALL_ENE_CORNER = (668.26, -236.46)
# 西斜段沿 [6](587.91,-230.93) -> [7](503.93,-427.12) 向南延伸至运动场北弯道西侧
WALL_WEST_START = (566.50, -280.95)
# 东直段沿 [4](668.26,-236.46) -> [3](669.00,-333.80) 向南延伸至大屏东南侧
WALL_EAST_END = (668.72, -296.50)
CAMPUS_WALL_POLYLINE = (
    WALL_WEST_START,
    WALL_NW_CORNER,
    WALL_NE_CORNER,
    WALL_ENE_CORNER,
    WALL_EAST_END,
)

# ---------------------------------------------------------------------------
# 2. 田径场北半圆精确极坐标参数（严格匹配 fields.track()）
# ---------------------------------------------------------------------------
TRACK_CENTER = (618.429, -363.200)
TRACK_AXIS_YAW = 0.005523502019397641
TRACK_STRAIGHT_HALF_M = 42.195
TRACK_OUTER_RADIUS_M = 47.50

# 各层相对 r = 47.50 m 的径向净偏距（严格 > 0，0.1 mm 紧贴现有田径场外缘消除暗缝且零重叠）
APRON_INNER_M = 0.0001
APRON_OUTER_M = 1.32          # 灰蓝色颗粒塑胶缓冲带，宽 1.32 m
DRAIN_INNER_M = 1.32
DRAIN_OUTER_M = 1.67          # 环场拼装镂空排水格栅，宽 0.35 m
DRAIN_WIDTH_M = DRAIN_OUTER_M - DRAIN_INNER_M
DRAIN_CENTER_M = 0.5 * (DRAIN_INNER_M + DRAIN_OUTER_M)
CURB_OUTER_M = 1.77           # 格栅外沿灰白混凝土窄压边石，宽 0.10 m
PATH_INNER_FROM_TRACK_M = 1.77
PATH_OUTER_FROM_TRACK_M = 5.57  # 亮天蓝色颗粒塑胶健身带，净宽 3.80 m
PATH_CENTER_M = 0.5 * (PATH_INNER_FROM_TRACK_M + PATH_OUTER_FROM_TRACK_M)
BRICK_BORDER_OUTER_M = 6.18     # 亮蓝带北沿旧红砖窄收边带，宽 0.61 m

# 角度区段定义（北半圆：180° 在正西，90° 在正北，0° 在正东；由西向东角度递减）
# 起止角严格对齐 fields.track() 48 段半圆（3.75° 步进），彻底消除弦高暗缝
APRON_DEG_WEST = 131.25
APRON_DEG_EAST = 37.50
PLAZA_DEG_WEST = 126.5
PLAZA_DEG_EAST = 109.0
BLUE_DEG_WEST = 109.0
BLUE_DEG_EAST = 54.0


def track_arc_frame(angle_deg: float, radial_offset: float = 0.0):
    """返回田径场北半圆上指定角度（度）与外偏距处的世界坐标、切向（西->东）与外法向。"""
    ang = math.radians(angle_deg)
    ca, sa = math.cos(TRACK_AXIS_YAW), math.sin(TRACK_AXIS_YAW)
    r = TRACK_OUTER_RADIUS_M + radial_offset
    lx = r * math.cos(ang)
    ly = TRACK_STRAIGHT_HALF_M + r * math.sin(ang)
    wx = TRACK_CENTER[0] + lx * ca - ly * sa
    wy = TRACK_CENTER[1] + lx * sa + ly * ca

    # 外法向 (cos, sin) 与 西->东切向 (sin, -cos)
    lnx, lny = math.cos(ang), math.sin(ang)
    ltx, lty = math.sin(ang), -math.cos(ang)
    nx = lnx * ca - lny * sa
    ny = lnx * sa + lny * ca
    tx = ltx * ca - lty * sa
    ty = ltx * sa + lty * ca
    tangent_yaw = math.atan2(ty, tx)
    return wx, wy, tx, ty, nx, ny, tangent_yaw


def sample_arc_points(deg_west: float, deg_east: float, radial_offset: float, step_deg: float = 1.0):
    """沿北半圆由西向东均匀采样点列。"""
    n = max(2, int(math.ceil(abs(deg_west - deg_east) / step_deg)))
    pts = []
    for i in range(n + 1):
        deg = deg_west + (deg_east - deg_west) * (i / n)
        x, y, *_ = track_arc_frame(deg, radial_offset)
        pts.append((x, y))
    return tuple(pts)


def stadium_boundary_world():
    """返回与 fields.track() 一致的运动场外边界点列（r = 47.50 m）。"""
    a, r = TRACK_STRAIGHT_HALF_M, TRACK_OUTER_RADIUS_M
    local = []
    for i in range(49):
        angle = math.pi * i / 48
        local.append((r * math.cos(angle), a + r * math.sin(angle)))
    for i in range(49):
        angle = math.pi + math.pi * i / 48
        local.append((r * math.cos(angle), -a + r * math.sin(angle)))
    local.append(local[0])
    x0, y0 = TRACK_CENTER
    ca, sa = math.cos(TRACK_AXIS_YAW), math.sin(TRACK_AXIS_YAW)
    return tuple((x0 + x * ca - y * sa, y0 + x * sa + y * ca) for x, y in local)


# 各类铺装多边形与中心线
# 内缘按 3.75° 严格匹配 fields.track() 48 段半圆折线顶点，避免弧弦矢高产生暗缝
APRON_SOUTH = sample_arc_points(APRON_DEG_WEST, APRON_DEG_EAST, APRON_INNER_M, 3.75)
APRON_NORTH = sample_arc_points(APRON_DEG_WEST, APRON_DEG_EAST, APRON_OUTER_M, 1.0)
TRACKSIDE_POLY = APRON_SOUTH + tuple(reversed(APRON_NORTH))

DRAIN_CENTER = sample_arc_points(APRON_DEG_WEST, APRON_DEG_EAST, DRAIN_CENTER_M, 1.0)
CURB_SOUTH = sample_arc_points(APRON_DEG_WEST, APRON_DEG_EAST, DRAIN_OUTER_M, 1.0)
CURB_NORTH = sample_arc_points(APRON_DEG_WEST, APRON_DEG_EAST, CURB_OUTER_M, 1.0)
CURB_POLY = CURB_SOUTH + tuple(reversed(CURB_NORTH))

PATH_SOUTH = sample_arc_points(BLUE_DEG_WEST, BLUE_DEG_EAST, PATH_INNER_FROM_TRACK_M, 1.0)
PATH_NORTH = sample_arc_points(BLUE_DEG_WEST, BLUE_DEG_EAST, PATH_OUTER_FROM_TRACK_M, 1.0)
PATH_CENTERLINE = sample_arc_points(BLUE_DEG_WEST, BLUE_DEG_EAST, PATH_CENTER_M, 1.0)
PATH_POLY = PATH_SOUTH + tuple(reversed(PATH_NORTH))

BRICK_BORDER_SOUTH = sample_arc_points(BLUE_DEG_WEST, BLUE_DEG_EAST, PATH_OUTER_FROM_TRACK_M, 1.0)
BRICK_BORDER_NORTH = sample_arc_points(BLUE_DEG_WEST, BLUE_DEG_EAST, BRICK_BORDER_OUTER_M, 1.0)
BRICK_BORDER_POLY = BRICK_BORDER_SOUTH + tuple(reversed(BRICK_BORDER_NORTH))

# 西门外红灰联锁砖入口广场（连接环场格栅外沿与球场西南门）
_PLAZA_ARC = sample_arc_points(PLAZA_DEG_WEST, PLAZA_DEG_EAST, CURB_OUTER_M, 1.0)
_PLAZA_NW = (594.50, -264.10)
_PLAZA_NE = (608.60, -263.95)
WEST_PLAZA_POLY = _PLAZA_ARC + (_PLAZA_NE, _PLAZA_NW)

# 亮蓝带北侧至围网/东围墙之间的自然泥土树带
# 54° 处沿蓝带端面径向折回，东段泥土贴住压边石，消除 t024 机位的三角草缝。
_SOUTH_DIRT_ARC = (
    sample_arc_points(BLUE_DEG_WEST, BLUE_DEG_EAST, BRICK_BORDER_OUTER_M - 0.10)
    + sample_arc_points(BLUE_DEG_EAST, APRON_DEG_EAST, CURB_OUTER_M - 0.02)
)
SOUTH_TREE_DIRT_POLY = _SOUTH_DIRT_ARC + (
    (668.40, -287.50),
    (668.10, -263.84),
    (FENCE_X_EAST, FENCE_Y_SOUTH),
    (FENCE_X_WEST, FENCE_Y_SOUTH),
)

# 篮球场北侧排水沟外至北校园围墙之间的自然泥土落叶树带
NORTH_TREE_DIRT_POLY = (
    (588.30, -234.60),
    (666.80, -234.60),
    (664.90, -230.65),
    (588.10, -231.08),
)

# 西侧草地/树地（西围网外至西斜校园围墙）
WEST_LAWN_POLY = (
    (571.60, -270.80),
    (594.50, -264.10),
    (FENCE_X_WEST, FENCE_Y_SOUTH),
    (FENCE_X_WEST, -234.60),
    (588.30, -234.60),
    (588.10, -231.08),
)

# ---------------------------------------------------------------------------
# 3. 全套健身器材精准排布（100% 对应 7 张原图 + 169 秒视频，由西向东）
# ---------------------------------------------------------------------------
# ① 西段 2 跨深绿色肋木架/爬梯架（位于亮蓝带最西端）
RIB_LADDER_DEGS = (107.8, 106.4, 105.0)
RIB_LADDER_OFFSET_M = 4.10
RIB_LADDER_HEIGHT_M = 2.35

# ② 嵌在亮蓝带里的方形泥土树池（紧挨肋木架与双杠之间，见视频 t080/t092）
EMBEDDED_TREE_PIT_DEG = 103.0
EMBEDDED_TREE_PIT_OFFSET_M = 4.25

# ③ 西段双杠（4 根深绿套筒柱 + 2 根平行浅灰长杠，见视频 t080/t092 与 photo 706）
PARALLEL_BAR_DEG_W = 100.8
PARALLEL_BAR_DEG_E = 97.2
PARALLEL_BAR_OFFSET_M = 3.65
PARALLEL_BAR_HEIGHT_M = 1.48
PARALLEL_BAR_SPACING_M = 0.52

# ④ 中段 6 跨高低连体单杠（7 根带白帽/白卡箍立柱，横杆由西向东递增，见 t055 与 photo 691）
STEPPED_PULLUP_DEGS = (94.0, 91.5, 89.0, 86.5, 84.0, 81.5, 79.0)
STEPPED_PULLUP_OFFSET_M = 3.55
STEPPED_PULLUP_BAR_HEIGHTS = (1.86, 1.98, 2.10, 2.22, 2.34, 2.46)

# ⑤ 单杠北侧红砖/泥土带：4 座白色弧臂双轮太极推手器（t068）+ 2 座米黄色直柱双圆盘太极揉推器（t045/t055/691/747）
WHITE_TAIJI_DEGS = (93.0, 90.2, 87.4, 84.6)
WHITE_TAIJI_OFFSET_M = 6.20
YELLOW_DISC_DEGS = (80.2, 76.8)
YELLOW_DISC_OFFSET_M = 6.05

# ⑥ 东段 2 座独立深绿四角云梯（每座 4 根带白帽立柱 + 低踏杠 + 浅灰斜折顶架与密集横档，中间明显断开，见 691/747/t045）
MONKEY_BAR_DEG_GROUPS = (
    (73.4, 69.2),
    (66.0, 61.8),
)
MONKEY_BAR_OFFSET_M = 3.65
MONKEY_BAR_WIDTH_M = 1.18   # 垂直跑道方向的窄跨宽度，符合实拍人体尺度
MONKEY_BAR_HEIGHT_M = 2.48
MONKEY_BAR_RUNGS_PER_RIG = 11

# ---------------------------------------------------------------------------
# 4. 东端户外 LED 四柱记分大屏、白灯杆与排水沟（见 t024 与 photo 691）
# ---------------------------------------------------------------------------
SCOREBOARD_CENTER = (649.20, -271.80)
SCOREBOARD_WIDTH_M = 6.60
SCOREBOARD_HEIGHT_M = 3.85
SCOREBOARD_BOTTOM_M = 2.85
SCOREBOARD_DEPTH_M = 0.94
# 正面面向西南偏南（田径跑道弯道与直道方向），两排共 4 根粗圆柱支撑
SCOREBOARD_YAW = -0.45

UTILITY_POLE_XY = (654.35, -274.20)
UTILITY_POLE_HEIGHT_M = 7.40

# 门区浅青蓝圆顶垃圾桶（位于西红砖广场靠弯道排水格栅一侧，见 t098/t102）
TRASH_BIN_DEG = 122.0
TRASH_BIN_OFFSET_M = 2.65

# 围网旁灰白小金属配电箱（见 t080/t148）
ELEC_BOX_XY = (614.20, -264.28)

# ---------------------------------------------------------------------------
# 5. 可替换校园树木锚点（全部标 reuseCampusTree=True，总装时替换正式植栽）
# ---------------------------------------------------------------------------
# 南侧树带（含 1 棵嵌在蓝带树池里的树 + 沿树带分布的大树，大屏前刻意留开视野）
_SOUTH_TREE_STATIONS = (
    (120.5, 6.2),   # 西红砖广场旁大树（t102/t106）
    (113.5, 6.4),   # 西门外大树（t098/t106）
    (EMBEDDED_TREE_PIT_DEG, EMBEDDED_TREE_PIT_OFFSET_M),  # 蓝带内嵌方形树池大树（t080/t092）
    (96.0, 6.8),
    (89.5, 7.2),
    (83.2, 7.1),
    (75.2, 7.0),
    (68.0, 7.2),
    (63.2, 8.4),    # 东云梯后，避让大屏正面（691 / t024）
)
SOUTH_TREE_POINTS = tuple(
    (track_arc_frame(deg, off)[0], track_arc_frame(deg, off)[1])
    for deg, off in _SOUTH_TREE_STATIONS
) + (
    (657.6, -271.5),  # 大屏东侧白灯杆后大树（t024/691）
    (662.2, -276.8),  # 东围墙内侧大树（t015/691）
    (664.4, -283.2),
)

# 球场北侧树带（排水沟与北校园围墙之间，见 photo 664/721/733 与 t140）
NORTH_TREE_POINTS = tuple(
    (594.5 + i * 6.0, -232.75 + (0.25 if i % 2 else -0.20))
    for i in range(12)
)

# 西侧草地背景树（西围网外，见 t106/t115）
WEST_TREE_POINTS = (
    (584.0, -242.0),
    (589.5, -249.5),
    (581.5, -256.5),
    (593.0, -257.5),
)

TREE_POINTS = SOUTH_TREE_POINTS + NORTH_TREE_POINTS + WEST_TREE_POINTS
TREE_COUNT = len(TREE_POINTS)

# ---------------------------------------------------------------------------
# 6. 实拍对标核验机位（与 691 / 706 / 747 / t024 / t106 / 678 实拍角度对应）
# ---------------------------------------------------------------------------
CAMERAS = {
    "photo_691_track_overview": ((624.0, -296.0, Z_BASE + 1.85), (636.0, -271.0, Z_BASE + 2.35), 26.0),
    "photo_706_west_curve": ((598.0, -287.5, Z_BASE + 1.75), (634.0, -271.5, Z_BASE + 2.15), 26.0),
    "photo_747_monkey_close": ((644.2, -280.2, Z_BASE + 1.65), (629.5, -272.2, Z_BASE + 1.55), 28.0),
    "video_024_scoreboard": ((642.5, -289.5, Z_BASE + 1.75), (649.8, -272.0, Z_BASE + 3.55), 28.0),
    "video_106_west_gate": ((596.5, -274.0, Z_BASE + 1.70), (607.5, -263.5, Z_BASE + 1.75), 28.0),
    "photo_678_court_to_weststand": ((648.0, -238.5, Z_BASE + 1.85), (610.0, -278.0, Z_BASE + 3.50), 26.0),
    "aerial_northfield": ((610.0, -310.0, Z_BASE + 26.0), (632.0, -258.0, Z_BASE + 1.50), 30.0),
}
