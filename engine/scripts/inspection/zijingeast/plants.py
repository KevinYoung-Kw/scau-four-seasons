# SPDX-License-Identifier: MIT
"""Convert authored trees to shared instances and reseat the existing south row."""


def plant(work, bed, tops, survey):
    # #14717 previously stood in the middle of the new stairs. Replant west
    # of the upper landing. Keep the other original trees on their XZ axes.
    moves, taken = [], []
    for i, x, y, z in survey['trees']:
        if 49000 <= z <= 49100 and 55800 <= x <= 78400:
            u, w = (58960, 49170) if i == 14717 else (x, z)
            level = tops['bank'].sample(u/100, w/100, -90)
            if level < -50:
                raise ValueError(f'No sloping garden for #{i}')
            moves.append([i, x, y, z, u, round(float(level)*100), w])
            x, z = u, w
        taken.append([x, z])
    if len(moves) != 25:
        raise ValueError('Resurvey the existing street trees')
    # Do not put small decorative trunks in a crossing or through a step.
    # Preserve the survey order and map that index back to the source object.
    plants, names = [], []
    for name, x, _, z, width, height in sorted(work["plants"], key=lambda r: ("Street" not in r[0], "Shrub" in r[0])):
        street, shrub = 'StreetTree' in name, 'Shrub' in name
        x, z = round(float(x)*100), round(float(z)*100)
        # Blender measures the full diameter. Forest instances use a
        # horizontal radius and a full vertical height, both in centimetres.
        width, h = round(float(width)*50), round(float(height)*100)
        if not street:
            if (61400 < x < 62400 and z >= 48900) or (67300 < x < 68150 and z < 47300):
                continue
            if 59100 <= x <= 59980 and 48900 <= z <= 49210:
                continue
            if min((x-a)**2+(z-b)**2 for a, b in taken) < (65 if shrub else 140)**2:
                continue
        floor = bed.ground(x/100, z/100)
        support = tops['walk' if street else 'bank'].sample(x/100, z/100, floor)
        y = round(float(max(floor, support))*100)
        # A mature canopy is not a separate solid. The engine derives its
        # trunk collider and instantiates the seasonal crown from this row.
        if shrub:
            width, h = min(104, width), min(205, h)
            code = 3 if (x + z) % 8 == 0 else 0
        elif street:
            code = 1 if 'Hero' in name else 0
            # Keep the posted speed legible down the lane. Retain the
            # surveyed trunk in its pit and trim only the adjacent crown.
            if 58600 <= x < 60600 and z < 48100:
                width = min(202, width)
        else:
            code = 0 if (x + z) % 3 == 0 else 1
        plants.append([x, y, z, width, h, code, 115 if street else 0])
        names.append(name)
        taken.append([x, z])
    if sum(v[-1] > 0 for v in plants) != 42:
        raise ValueError('Missing limewashed tree')
    print('Tree rows:', len(plants), 'new,', len(moves), 'reseated')
    return moves, plants, names
