// SPDX-License-Identifier: MIT
// JoltPhysics cf16769bb0ede9c45d57d06068ff0689e9702f5c, see ../../licenses/Jolt.txt.
#include <Jolt/Jolt.h>
#include <Jolt/Physics/Constraints/ConstraintPart/SwingTwistConstraintPart.h>

// One synchronous caller per module. Reuse a single XYZW result without
// exposing Jolt's object layout, allocating a heap or requiring WASI.
static float result[4];
extern "C" float *output() { return result; }

extern "C" unsigned limit(float x, float y, float z, float w,
                          float lo, float hi, float swing_y, float swing_z) {
    JPH::SwingTwistConstraintPart part;
    part.SetLimits(lo, hi, -swing_y, swing_y, -swing_z, swing_z);
    JPH::Quat swing, twist;
    JPH::Quat(x, y, z, w).GetSwingTwist(swing, twist);
    JPH::uint mask;
    part.ClampSwingTwist(swing, twist, mask);
    if (mask) {
        const JPH::Quat q = (swing * twist).Normalized();
        result[0] = q.GetX();
        result[1] = q.GetY();
        result[2] = q.GetZ();
        result[3] = q.GetW();
    }
    return mask;
}
