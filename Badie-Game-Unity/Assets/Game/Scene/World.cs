using Badie.Motion;
using Badie.Rules;
using UnityEngine;

namespace Badie.Scene
{
    /// <summary>规则和动作用网页的坐标（右手系，近处的人在 +z），画面用 Unity 的（左手系）：z 反过来</summary>
    public static class World
    {
        public static Vector3 Of(in V3 p) => new((float)p.X, (float)p.Y, -(float)p.Z);
        public static Vector3 Of(in Vec p) => new((float)p.X, (float)p.Y, -(float)p.Z);
        public static Vector3 Of(double x, double y, double z) => new((float)x, (float)y, -(float)z);
        public static Quaternion Of(in Quat q) => new(-(float)q.X, -(float)q.Y, (float)q.Z, (float)q.W);
        public static V3 Back(Vector3 p) => new(p.x, p.y, -p.z);
    }
}
