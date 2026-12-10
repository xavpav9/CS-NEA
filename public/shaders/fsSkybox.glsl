#version 300 es

precision highp float;

in vec4 v_position;

uniform samplerCube u_skybox;
uniform mat4 u_viewDirectionProjectionInverse;

out vec4 outColour;

void main() {
  vec4 texcoord = u_viewDirectionProjectionInverse * v_position;
  outColour = texture(u_skybox, normalize(texcoord.xyz / texcoord.w));
}
