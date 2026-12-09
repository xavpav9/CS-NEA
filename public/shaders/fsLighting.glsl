#version 300 es

precision highp float;

in vec2 v_texcoord;
in vec3 v_normal;
in vec3 v_surfaceToLight;
in vec3 v_surfaceToCamera;

uniform sampler2D u_image;
uniform float u_glossy;

out vec4 outColour;

void main() {
  vec3 surfaceToLight = normalize(v_surfaceToLight);
  vec3 surfaceToCamera = normalize(v_surfaceToCamera);
  vec3 halfVector = normalize(surfaceToLight + surfaceToCamera);
  vec3 normal = normalize(v_normal);
  float light = max(0.0, dot(normal, surfaceToLight));
  float specular = max(0.0, dot(normal, halfVector));
  float brightness = 800.0;

  outColour = texture(u_image, v_texcoord);
  outColour.rgb *= pow(light, .2);
  outColour.rgb += pow(specular, brightness) * u_glossy;
}
