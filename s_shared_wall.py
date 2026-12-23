"""Fixed wall assignments for the parallel-door experiment."""

from itertools import pairwise


class SharedWall:
    """One uncut segment, with doors ordered from its origin to its end."""

    def __init__(self, edge, doors, gap):
        self.edge = edge
        self.length = edge.get_length()
        self.direction = edge.get_dir()
        self.gap = gap
        # Opposite half-edges describe the same physical wall. Keep ECS order
        # (and therefore door identity) independent of the order of the cuts.
        for door in doors:
            if door.bind_edge is edge.twin:
                door.bind_edge = edge
                if door.ratio is not None:
                    door.ratio = 1 - door.ratio
        if all(d.ratio is None for d in doors):
            # Configured cases can omit positions. Share slack equally among
            # the two ends and the gaps, even for unequal door widths.
            free = (
                self.length
                - sum(d.d_len for d in doors)
                - gap * (len(doors) - 1)
            )
            if free < -1e-12:
                raise ValueError("Not enough wall for all doors and gaps.")
            slack = max(free, 0) / (len(doors) + 1)
            x = slack
            for door in doors:
                door.ratio = (x + door.d_len / 2) / self.length
                x += door.d_len + gap + slack
        if any(d.ratio is None for d in doors):
            raise ValueError("Specify all door positions on a wall or none.")
        self.doors = sorted(doors, key=lambda d: d.ratio)
        self.validate({d: d.ratio for d in doors})

    def validate(self, ratios):
        for door in self.doors:
            margin = door.d_len / (2 * self.length)
            if not margin <= ratios[door] <= 1 - margin:
                raise ValueError("Door extends beyond its wall.")
        for a, b in pairwise(self.doors):
            separation = (ratios[b] - ratios[a]) * self.length
            # Studio rounds screen positions to eight decimal places.
            if (
                separation + max(1e-12, 1e-7 * self.gap)
                < (a.d_len + b.d_len) / 2 + self.gap
            ):
                raise ValueError(
                    "Doors overlap or leave too little wall between them."
                )

    def _center_bounds(self, i, j):
        """Outermost feasible centers of a group, in wall distance units."""
        left, right = 0, self.length
        if i:
            prev = self.doors[i - 1]
            left = prev.ratio * self.length + prev.d_len / 2 + self.gap
        if j + 1 < len(self.doors):
            nxt = self.doors[j + 1]
            right = nxt.ratio * self.length - nxt.d_len / 2 - self.gap
        return left + self.doors[i].d_len / 2, right - self.doors[j].d_len / 2

    def limits(self, door):
        """Feasible ratios when all other openings stay put."""
        i = self.doors.index(door)
        left, right = self._center_bounds(i, i)
        low, high = door.move_limit
        return max(low, left / self.length), min(high, right / self.length)

    def project(self, targets):
        """Project simultaneous targets onto the ordered, separated centers."""
        # Subtract the packed positions: feasible residuals are nondecreasing
        # between zero and the total free space. Pool adjacent violations to
        # find the nearest such sequence, without favoring either end.
        offsets, blocks = [], []
        left = 0.0
        for door in self.doors:
            offset = left + door.d_len / 2
            offsets.append(offset)
            left += door.d_len + self.gap
            total = targets[door] * self.length - offset
            count = 1
            while blocks and blocks[-1][0] > total / count:
                mean, size = blocks.pop()
                total += mean * size
                count += size
            blocks.append((total / count, count))
        free = self.length - left + self.gap
        i = 0
        for mean, count in blocks:
            shift = max(0.0, min(free, mean))
            for _ in range(count):
                door = self.doors[i]
                targets[door] = (offsets[i] + shift) / self.length
                i += 1

    def slide(self, delta, move, door=None):
        """Reflect a single door or a rigid group within its feasible interval."""
        doors = self.doors
        i, j = 0, len(doors) - 1
        if door is not None:
            i = j = doors.index(door)
        left, right = self._center_bounds(i, j)
        lo = left - doors[i].ratio * self.length
        hi = right - doors[j].ratio * self.length
        span = hi - lo
        if span <= 1e-12:
            return
        shift = hi - abs((delta - lo) % (2 * span) - span)
        for d in doors[i : j + 1]:
            low, high = d.move_limit
            move(d, min(high, max(low, d.ratio + shift / self.length)))
