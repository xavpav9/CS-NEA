#version 300 es

in vec4 a_position;
in vec2 a_texcoord;
in vec3 a_normal;

uniform mat4 u_world;
uniform mat4 u_viewProjection;
uniform vec3 u_cameraPosition;
uniform vec3 u_lightPosition;

out vec2 v_texcoord;
out vec3 v_normal;
out vec3 v_surfaceToLight;
out vec3 v_surfaceToCamera;

void main() {
  gl_Position = u_viewProjection * u_world * a_position;
  v_texcoord = a_texcoord;

  vec3 surfacePosition = (u_world * a_position).xyz;
  v_surfaceToLight = u_lightPosition - surfacePosition;
  v_surfaceToCamera = u_cameraPosition - surfacePosition;

  mat4 worldInverseTranspose = transpose(inverse(u_world));
  v_normal = mat3(worldInverseTranspose) * a_normal;
}
