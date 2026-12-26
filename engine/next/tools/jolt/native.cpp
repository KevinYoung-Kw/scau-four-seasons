// SPDX-License-Identifier: MIT
// Native reference. Read XYZW and four angular bounds per line.
// Kept independent of the WASM entry point, its result buffer and JS glue.
#include <Jolt/Jolt.h>
#include <Jolt/Physics/Constraints/ConstraintPart/SwingTwistConstraintPart.h>
#include <cstdio>

int main() {
    float x, y, z, w, lo, hi, sy, sz;
    while (std::scanf("%f%f%f%f%f%f%f%f", &x, &y, &z, &w, &lo, &hi, &sy, &sz) == 8) {
        JPH::Quat initial(x, y, z, w), swing, twist;
        initial.GetSwingTwist(swing, twist);
        JPH::SwingTwistConstraintPart joint;
        joint.SetSwingType(JPH::ESwingType::Cone);
        joint.SetLimits(lo, hi, -sy, sy, -sz, sz);
        JPH::uint mask;
        joint.ClampSwingTwist(swing, twist, mask);
        JPH::Quat q = mask ? (swing * twist).Normalized() : initial;
        std::printf("%u %.9g %.9g %.9g %.9g\n", mask, q.GetX(), q.GetY(), q.GetZ(), q.GetW());
    }
    return 0;
}
