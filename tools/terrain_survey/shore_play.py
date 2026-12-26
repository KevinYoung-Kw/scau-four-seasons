# SPDX-License-Identifier: GPL-3.0-only
"""Generate bidirectional tests from the signed bend, without changing the game."""

import argparse
from pathlib import Path

import numpy as np
from shore_road import inside_trace
from survey import read, write


def walks(profile):
    line = np.array(profile["profile"])
    lo, hi = profile["range"]
    stations = np.arange(lo + 0.4, hi - 0.24, 0.4)
    crest = np.column_stack((stations, np.interp(stations, *line.T)))
    keep = [*range(0, len(crest) - 3, 4), -1]
    return [
        {
            "name": f"bend-{offset}",
            "points": inside_trace(crest, offset * 0.01)[keep].round(3).tolist(),
        }
        for offset in (20, 55, 110, 170, 250, -12, -35)
    ]


def rides(way, name, lanes, start, end):
    return [
        {
            "name": f"{name}-{lane}-{direction}",
            "way": way,
            "side": side,
            "start": a,
            "end": b,
        }
        for side, lane in enumerate(lanes, start=-1)
        for a, b, direction in ((start, end, "out"), (end, start, "back"))
    ]


def street_walks(course):
    """Sample actual longitudinal strips and include both road shoulders."""
    tests=[]
    for start,end,lanes in (
        (20,60,[.35,1.35,2.5,4,5.5,6.5,7.6]),
        (4,88,[1.15,4.,6.85])
    ):
        for offset in lanes:
            j=int(offset)
            fraction=offset-j
            strips=course.grid[start:end+1,j:j+2,::2]
            points=(1-fraction)*strips[:,0]+fraction*strips[:,1]
            tests.append({"name":f"west-{start}-{offset}","points":points.round(4).tolist()})
    return tests


def frontage_walks(course):
    """Both sides of the west fork, down to the lower square and onto
    the section of the lane passing the west end of the dormitory."""
    from west_course import ribbon
    ties=ribbon(course.part.positions()[course.part.index],*course.source["tieIn"])
    neck=np.vstack([ties[:-1],course.grid[:16]])
    approach=[{"name":f"square-{j}", "points":neck[:,j,::2].round(4).tolist()}
              for j in (2,4,6)]
    lane=course.lake.positions()[course.lake.index[:30]]
    edges=lane[::2,::2,::2]
    if not np.array_equal(lane[2:30:2,0],lane[:28:2,1]) or len(edges)!=15:
        raise ValueError("recheck branch paths")
    routes=[]
    for fraction in (.16,.5,.84):
        line=edges[:,0]+fraction*(edges[:,1]-edges[:,0])
        routes.append({"name":f"shore-{fraction}", "points":line.round(4).tolist()})
    return approach+routes


def entrance_walks(course,approach=True):
    """Walk the full ramp, then converge into the narrower doorway.
    The two straight outer traces are retained separately as jamb probes.
    """
    x=np.linspace(-1112.5,-1095.7,49)
    centre=np.interp(x,*course.origin.T)
    s=course.entrance["landing"][0][0]
    width=np.interp(x,[s-3,s+1],[1.15,.72]) if approach else 1.15
    return [
        {"name":f"landing-{d}", "points": np.column_stack(
            (x, centre+np.sign(d)*np.minimum(abs(d),width))
        ).round(4).tolist()}
        for d in (-1.15,-.62,0,.62,1.15)
    ]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    dest = parser.parse_args().out
    dest.mkdir(parents=True)
    from game_relief import ENGINE
    from west_course import Course
    course=Course(ENGINE,read(ENGINE/"content/campus/atlas.json"))
    write(dest/"street.json",street_walks(course))
    write(dest/"turn.json",frontage_walks(course))
    write(dest/"entrance.json",entrance_walks(course))
    write(dest/"jamb.json",entrance_walks(course,False)[::4])
    write(dest/"street-drive.json",rides(course.recipe["way"],"hs-road",["hill","middle","lake"],4,90))
    road = read(Path(__file__).with_name("shore_section.json"))["road"]
    write(dest / "walk.json", walks(road))
    write(
        dest / "drive.json",
        rides("613986272.0", "hs48", ["lake", "road", "court"], 222, 302),
    )
