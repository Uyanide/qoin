// 天幕与水面共用，这样水面才能无缝地消失在天际线里
uniform vec3 uTint;
uniform float uGlow;

vec3 sky(vec3 dir, float time) {
  float h = abs(dir.y);
  float around = atan(dir.x, -dir.z);
  // 两个相位叠加，消除 atan 的接缝
  float mist = mix(
    fbm(vec2(around * 2.2 + time * 0.012, h * 5.0 - time * 0.008)),
    fbm(vec2(dir.x * 3.0 + 9.0, h * 5.0 - time * 0.008)),
    smoothstep(2.0, 3.0, abs(around))
  );
  float horizon = exp(-h * 16.0) + 0.16 * exp(-h * 3.5);
  float ahead = 0.12 + 0.88 * pow(max(-dir.z, 0.0), 6.0);
  vec3 base = vec3(0.0016, 0.002, 0.0036);
  return base + uTint * horizon * ahead * (0.04 + 0.5 * mist * mist) * uGlow;
}
