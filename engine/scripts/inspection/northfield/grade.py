# SPDX-License-Identifier: MIT
"""Shared field datum. Rebuild only the old court footprints and the bank behind them."""
import math

# The scanned track top sits at .38 m in the signed WSP.
DATUM = 6.095
# TS-013: one support for the blue rubber, painted keys, lines and apron.
DECK = .363


class Survey:
    def __init__(self, data):
        self.grid, self.changes = {}, []
        for x, z, i, before in data['measurements']:
            # Retire the raised remnants of the three old pitches. Keep
            # the surveyed bank to the north and slope down to the drain.
            after = before
            if 586 <= x <= 666 and 232 <= z <= 264:
                after = min(before, 24 + max(0, 234-z)*17)
            if 570 <= x < 586 and x >= 587.91-(z-230.93)*21.41/50.02-1.25 and z <= 264.2+(594.5-x)*.34:
                after = min(before, 35)
            self.grid[x, z] = after
            if after < before:
                self.changes.append([i, before, after])
        if not self.changes:
            raise ValueError('Missing original court levels')

    def height(self, x, z):
        # Match Surface.height: the grid is triangulated, not bilinear.
        i, j = 2*math.floor(x/2), 2*math.floor(z/2)
        u, v = (x-i)/2, (z-j)/2
        a, b = self.grid[i, j], self.grid[i+2, j]
        c, d = self.grid[i, j+2], self.grid[i+2, j+2]
        return (a+(b-a)*u+(c-a)*v+max(0., u+v-1)*(a-b-c+d))*.01
