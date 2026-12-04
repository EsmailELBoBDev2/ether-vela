// Line-by-line port of runtime/replay-webgl.js. Two deliberate differences, both about GL binding state the
// reference leaves wrong in edge cases:
//  - FB_ATTACH_* and BLIT bind other framebuffers to do their work; afterwards the logical framebuffer (the last
//    BIND_FB) is bound again. The reference leaves the attached one bound (and CLEAR then binds the screen), so a
//    target created between two draws to the same framebuffer would send the second draw to the wrong place,
//    because glrec only re-sends BIND_FB when the framebuffer changes.
//  - GLES has no UNPACK_FLIP_Y: flipped uploads are flipped on the CPU.
#include "executor.h"
#include "commands.h"

#include <android/log.h>

#include <algorithm>
#include <cstring>

#define LOGW(...) __android_log_print(ANDROID_LOG_WARN, "VizExec", __VA_ARGS__)

namespace {
enum SF { BLEND = 1, DEPTH_TEST = 2, CULL = 4, A2C = 8, DEPTH_WRITE = 16 };

int pixelBytes(int format, int type) {
  int channels;
  switch (format) {
    case GL_RED: case GL_DEPTH_COMPONENT: channels = 1; break;
    case GL_RG: channels = 2; break;
    case GL_RGB: channels = 3; break;
    case GL_RGBA: channels = 4; break;
    default: return 0;
  }
  switch (type) {
    case GL_BYTE: case GL_UNSIGNED_BYTE: return channels;
    case GL_SHORT: case GL_UNSIGNED_SHORT: case GL_HALF_FLOAT: return 2 * channels;
    case GL_INT: case GL_UNSIGNED_INT: case GL_FLOAT: return 4 * channels;
    default: return 0;
  }
}
}  // namespace

using namespace viz;

GlesExecutor::GlesExecutor() { glGenVertexArrays(1, &defaultVao_); }

GlesExecutor::~GlesExecutor() {
  if (abandoned_) return;
  auto del = [](std::vector<GLuint>& v, void (*f)(GLsizei, const GLuint*)) { for (GLuint n : v) if (n) f(1, &n); v.clear(); };
  del(tex_, glDeleteTextures); del(fbs_, glDeleteFramebuffers); del(rbs_, glDeleteRenderbuffers);
  del(bufs_, glDeleteBuffers); del(vaos_, glDeleteVertexArrays);
  for (auto& p : progs_) if (p.p) glDeleteProgram(p.p);
  glDeleteVertexArrays(1, &defaultVao_);
}

int GlesExecutor::takeGlErrors() {
  for (GLenum e; (e = glGetError()) != GL_NO_ERROR;) {
    if (errors_ < 20) LOGW("GL error 0x%x", e);
    errors_++;
  }
  int n = errors_;
  errors_ = 0;
  return n;
}

GlesExecutor::LinkResult GlesExecutor::link(int id, const std::string& vsSrc, const std::string& fsSrc) {
  LinkResult r;
  if (!validId(id)) { r.log = "Invalid visualizer program ID"; return r; }
  auto compile = [&](GLenum type, const std::string& src) -> GLuint {
    GLuint s = glCreateShader(type);
    const char* p = src.c_str();
    glShaderSource(s, 1, &p, nullptr);
    glCompileShader(s);
    GLint ok = 0;
    glGetShaderiv(s, GL_COMPILE_STATUS, &ok);
    if (!ok) {
      GLint len = 0; glGetShaderiv(s, GL_INFO_LOG_LENGTH, &len);
      std::string log(std::max(len, 1), '\0'); glGetShaderInfoLog(s, len, nullptr, log.data());
      r.log += (type == GL_VERTEX_SHADER ? "vertex: " : "fragment: ") + log;
      glDeleteShader(s);
      return 0;
    }
    return s;
  };
  GLuint vs = compile(GL_VERTEX_SHADER, vsSrc), fs = vs ? compile(GL_FRAGMENT_SHADER, fsSrc) : 0;
  if (!vs || !fs) { if (vs) glDeleteShader(vs); return r; }
  GLuint p = glCreateProgram();
  glAttachShader(p, vs); glAttachShader(p, fs); glLinkProgram(p);
  glDeleteShader(vs); glDeleteShader(fs);
  GLint ok = 0;
  glGetProgramiv(p, GL_LINK_STATUS, &ok);
  if (!ok) {
    GLint len = 0; glGetProgramiv(p, GL_INFO_LOG_LENGTH, &len);
    std::string log(std::max(len, 1), '\0'); glGetProgramInfoLog(p, len, nullptr, log.data());
    r.log = log;
    glDeleteProgram(p);
    return r;
  }
  Program P; P.p = p;
  GLint count = 0, maxLen = 0;
  glGetProgramiv(p, GL_ACTIVE_UNIFORMS, &count);
  glGetProgramiv(p, GL_ACTIVE_UNIFORM_MAX_LENGTH, &maxLen);
  std::vector<char> name(std::max(maxLen, 1) + 1);
  for (GLint i = 0; i < count; i++) {
    GLsizei len = 0; GLint size = 0; GLenum type = 0;
    glGetActiveUniform(p, i, GLsizei(name.size()), &len, &size, &type, name.data());
    std::string full(name.data(), len);
    P.locs.push_back(glGetUniformLocation(p, full.c_str()));
    if (full.size() > 3 && full.compare(full.size() - 3, 3, "[0]") == 0) full.resize(full.size() - 3);
    r.uniforms.push_back({full, int(type), int(size)});
  }
  if (id >= int(progs_.size())) progs_.resize(id + 64);
  if (progs_[id].p) glDeleteProgram(progs_[id].p);
  progs_[id] = std::move(P);
  r.ok = true;
  return r;
}

const uint8_t* GlesExecutor::flipRows(const uint8_t* data, int row, int h) {
  flip_.resize(size_t(row) * h);
  for (int y = 0; y < h; y++) memcpy(&flip_[size_t(y) * row], data + size_t(h - 1 - y) * row, row);
  return flip_.data();
}

void GlesExecutor::stateOut() {
  const State& s = state_;
  auto en = [](GLenum cap, bool on) { on ? glEnable(cap) : glDisable(cap); };
  en(GL_BLEND, s.flags & BLEND); en(GL_DEPTH_TEST, s.flags & DEPTH_TEST); en(GL_CULL_FACE, s.flags & CULL);
  en(GL_SAMPLE_ALPHA_TO_COVERAGE, s.flags & A2C);
  glDepthMask((s.flags & DEPTH_WRITE) ? GL_TRUE : GL_FALSE);
  glBlendFunc(s.src, s.dst); glDepthFunc(s.depthFunc); glCullFace(s.cull);
  glColorMask(s.mask & 1, (s.mask >> 1) & 1, (s.mask >> 2) & 1, (s.mask >> 3) & 1);
}

bool GlesExecutor::run(const int32_t* I, int words) {
  if (!I || words < 1 || I[0] != words) return false;
  auto ref = [](const auto& resources, int id, bool zero = false) {
    return id == 0 ? zero : get(resources, id) != 0;
  };
  auto create = [](const auto& resources, int id) { return validId(id) && !get(resources, id); };
  auto program = [&](int id) {
    return validId(id) && id < int(progs_.size()) && progs_[id].p;
  };
  auto scalar = [&](int at) {
    float value;
    std::memcpy(&value, I + at, sizeof(value));
    return value;
  };
  auto bytesAt = [&](int at) { return reinterpret_cast<const uint8_t*>(I + at + 1); };
  int k = 1;
  while (k < words) {
    const int op = I[k++];
    if (!commandFits(op, I + k, words - k)) return false;
    switch (op) {
      case TEX_CREATE: { if (!create(tex_, I[k])) return false; GLuint t = 0; glGenTextures(1, &t); put(tex_, I[k++], t); break; }
      case TEX_DELETE: { if (!validId(I[k])) return false; GLuint t = get(tex_, I[k]); if (t) glDeleteTextures(1, &t); if (t) tex_[I[k]] = 0; k++; break; }
      case TEX_IMAGE: {
        if (!ref(tex_, I[k])) return false;
        const GLuint t = get(tex_, I[k]); const int ifmt = I[k + 1], w = I[k + 2], h = I[k + 3], fmt = I[k + 4], type = I[k + 5], flip = I[k + 6];
        k += 7;
        const int len = I[k];
        const uint8_t* data = len ? bytesAt(k) : nullptr;
        k += 1 + bytesWords(len);
        if (w < 0 || h < 0) return false;
        if (data) {
          const int stride = pixelBytes(fmt, type);
          if (!pixelsFit(w, h, stride, len)) return false;
          if (flip && w > 0 && h > 1) data = flipRows(data, w * stride, h);
        }
        glBindTexture(GL_TEXTURE_2D, t); glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
        glTexImage2D(GL_TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
        break;
      }
      case TEX_SUB: {
        if (!ref(tex_, I[k])) return false;
        const GLuint t = get(tex_, I[k]); const int x = I[k + 1], y = I[k + 2], w = I[k + 3], h = I[k + 4], fmt = I[k + 5], type = I[k + 6];
        k += 7;
        const int len = I[k]; const uint8_t* data = bytesAt(k); k += 1 + bytesWords(len);
        if (!pixelsFit(w, h, pixelBytes(fmt, type), len)) return false;
        glBindTexture(GL_TEXTURE_2D, t); glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
        glTexSubImage2D(GL_TEXTURE_2D, 0, x, y, w, h, fmt, type, data);
        break;
      }
      case TEX_PARAM:
        if (!ref(tex_, I[k])) return false;
        glBindTexture(GL_TEXTURE_2D, get(tex_, I[k]));
        glTexParameteri(GL_TEXTURE_2D, I[k + 1], I[k + 2]);
        k += 3;
        break;
      case TEX_MIPMAP:
        if (!ref(tex_, I[k])) return false;
        glBindTexture(GL_TEXTURE_2D, get(tex_, I[k++]));
        glGenerateMipmap(GL_TEXTURE_2D);
        break;
      case TEX_IMAGE_HOST: {
        if (!(ref(tex_, I[k]) && I[k + 2] >= 0 && I[k + 3] >= 0)) return false;
        // Host images (text atlases) are not part of the spike: allocate a blank texture of the right size.
        static bool warned = false;
        if (!warned) { warned = true; LOGW("TEX_IMAGE_HOST: host images are not supported in the spike"); }
        glBindTexture(GL_TEXTURE_2D, get(tex_, I[k])); glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, I[k + 2], I[k + 3], 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
        k += 7;
        break;
      }
      case FB_CREATE: { if (!create(fbs_, I[k])) return false; GLuint f = 0; glGenFramebuffers(1, &f); put(fbs_, I[k++], f); break; }
      case FB_DELETE: {
        if (!validId(I[k])) return false;
        GLuint f = get(fbs_, I[k]);
        if (f) {
          if (f == fb_) fb_ = 0;
          glDeleteFramebuffers(1, &f);
          fbs_[I[k]] = 0;
        }
        k++;
        break;
      }
      case FB_ATTACH_TEX:
        if (!(ref(fbs_, I[k]) && ref(tex_, I[k + 2], true))) return false;
        glBindFramebuffer(GL_FRAMEBUFFER, get(fbs_, I[k]));
        glFramebufferTexture2D(GL_FRAMEBUFFER, I[k + 1], GL_TEXTURE_2D, get(tex_, I[k + 2]), 0);
        glBindFramebuffer(GL_FRAMEBUFFER, fb_);
        k += 3;
        break;
      case FB_ATTACH_RB:
        if (!(ref(fbs_, I[k]) && ref(rbs_, I[k + 2], true))) return false;
        glBindFramebuffer(GL_FRAMEBUFFER, get(fbs_, I[k]));
        glFramebufferRenderbuffer(GL_FRAMEBUFFER, I[k + 1], GL_RENDERBUFFER, get(rbs_, I[k + 2]));
        glBindFramebuffer(GL_FRAMEBUFFER, fb_);
        k += 3;
        break;
      case RB_CREATE: { if (!create(rbs_, I[k])) return false; GLuint r = 0; glGenRenderbuffers(1, &r); put(rbs_, I[k++], r); break; }
      case RB_DELETE: { if (!validId(I[k])) return false; GLuint r = get(rbs_, I[k]); if (r) glDeleteRenderbuffers(1, &r); if (r) rbs_[I[k]] = 0; k++; break; }
      case RB_STORAGE:
        if (!(ref(rbs_, I[k]) && I[k + 1] >= 0 && I[k + 3] >= 0 && I[k + 4] >= 0)) return false;
        glBindRenderbuffer(GL_RENDERBUFFER, get(rbs_, I[k]));
        if (I[k + 1] > 0) glRenderbufferStorageMultisample(GL_RENDERBUFFER, I[k + 1], I[k + 2], I[k + 3], I[k + 4]);
        else glRenderbufferStorage(GL_RENDERBUFFER, I[k + 2], I[k + 3], I[k + 4]);
        k += 5;
        break;
      case BUF_CREATE: { if (!create(bufs_, I[k])) return false; GLuint b = 0; glGenBuffers(1, &b); put(bufs_, I[k++], b); break; }
      case BUF_DATA: {
        if (!(ref(bufs_, I[k]) && (I[k + 1] == 0 || I[k + 1] == 1))) return false;
        const GLuint b = get(bufs_, I[k]); const int el = I[k + 1]; k += 2;
        const int len = I[k]; const uint8_t* data = bytesAt(k); k += 1 + bytesWords(len);
        const GLenum target = el ? GL_ELEMENT_ARRAY_BUFFER : GL_ARRAY_BUFFER;
        glBindVertexArray(defaultVao_);
        glBindBuffer(target, b); glBufferData(target, len, data, GL_STATIC_DRAW);
        if (el) glBindBuffer(target, 0);
        break;
      }
      case VAO_CREATE: { if (!create(vaos_, I[k])) return false; GLuint v = 0; glGenVertexArrays(1, &v); put(vaos_, I[k++], v); break; }
      case VAO_ATTRIB: {
        if (!(ref(vaos_, I[k]) && ref(bufs_, I[k + 2], true) && I[k + 1] >= 0 && I[k + 6] >= 0 && I[k + 7] >= 0 && I[k + 8] >= 0)) return false;
        const GLuint loc = I[k + 1], b = get(bufs_, I[k + 2]);
        glBindVertexArray(get(vaos_, I[k]));
        if (b) {
          glBindBuffer(GL_ARRAY_BUFFER, b);
          glVertexAttribPointer(loc, I[k + 3], I[k + 4], I[k + 5] ? GL_TRUE : GL_FALSE, I[k + 6], reinterpret_cast<const void*>(intptr_t(I[k + 7])));
        }
        glVertexAttribDivisor(loc, I[k + 8]);
        I[k + 9] ? glEnableVertexAttribArray(loc) : glDisableVertexAttribArray(loc);
        k += 10;
        break;
      }
      case VAO_ELEMENTS:
        if (!(ref(vaos_, I[k]) && ref(bufs_, I[k + 1], true))) return false;
        glBindVertexArray(get(vaos_, I[k]));
        glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, get(bufs_, I[k + 1]));
        k += 2;
        break;
      case USE_PROGRAM: {
        const int id = I[k++];
        if (id != 0 && !program(id)) return false;
        prog_ = id ? progs_[id].p : 0;
        glUseProgram(prog_);
        break;
      }
      case UNIFORM: {
        const int id = I[k], li = I[k + 1], kind = I[k + 2], count = I[k + 3];
        k += 4;
        if (!program(id)) return false;
        const Program* P = &progs_[id];
        if (li < 0 || li >= int(P->locs.size())) return false;
        const int nw = uniformComponents(kind) * count;
        const GLint loc = P->locs[li];
        if (loc >= 0) {
          if (prog_ != P->p) { prog_ = P->p; glUseProgram(prog_); }
          const float* v = reinterpret_cast<const float*>(I + k);
          switch (kind) {
            case I1: glUniform1iv(loc, count, I + k); break;
            case F1: glUniform1fv(loc, count, v); break;
            case F2: glUniform2fv(loc, count, v); break;
            case F3: glUniform3fv(loc, count, v); break;
            case F4: glUniform4fv(loc, count, v); break;
            case M3: glUniformMatrix3fv(loc, count, GL_FALSE, v); break;
            default: glUniformMatrix4fv(loc, count, GL_FALSE, v); break;
          }
        }
        k += nw;
        break;
      }
      case BIND_FB:
        if (!ref(fbs_, I[k], true)) return false;
        fb_ = get(fbs_, I[k++]);
        glBindFramebuffer(GL_FRAMEBUFFER, fb_);
        break;
      case VIEWPORT: glViewport(I[k], I[k + 1], I[k + 2], I[k + 3]); k += 4; break;
      case CLEAR:
        glClearColor(scalar(k + 1), scalar(k + 2), scalar(k + 3), scalar(k + 4)); glClearDepthf(scalar(k + 5));
        glDepthMask(GL_TRUE); glColorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
        glClear(I[k]);
        k += 6;
        stateOut();
        break;
      case STATE:
        state_ = {I[k], I[k + 1], I[k + 2], I[k + 3], I[k + 4], I[k + 5]};
        k += 6;
        stateOut();
        break;
      case BIND_TEX:
        if (!(I[k] >= 0 && I[k] < 16 && ref(tex_, I[k + 1], true))) return false;
        glActiveTexture(GL_TEXTURE0 + I[k]);
        glBindTexture(GL_TEXTURE_2D, get(tex_, I[k + 1]));
        k += 2;
        break;
      case DRAW:
        if (!(ref(vaos_, I[k + 4], true) && I[k + 1] >= 0 && I[k + 2] >= 0 && I[k + 3] >= 0)) return false;
        glBindVertexArray(I[k + 4] ? get(vaos_, I[k + 4]) : defaultVao_);
        glDrawArraysInstanced(I[k], I[k + 1], I[k + 2], I[k + 3]);
        k += 5;
        break;
      case DRAW_ELEMENTS: {
        if (!(ref(vaos_, I[k + 5]) && I[k + 1] >= 0 && I[k + 2] == GL_UNSIGNED_INT && I[k + 3] >= 0 && I[k + 4] >= 0)) return false;
        glBindVertexArray(get(vaos_, I[k + 5]));
        GLint elements = 0;
        glGetIntegerv(GL_ELEMENT_ARRAY_BUFFER_BINDING, &elements);
        if (!elements) return false;
        GLint64 size = 0;
        glGetBufferParameteri64v(GL_ELEMENT_ARRAY_BUFFER, GL_BUFFER_SIZE, &size);
        if (int64_t(I[k + 3]) + int64_t(I[k + 1]) * int64_t(sizeof(uint32_t)) > size) return false;
        glDrawElementsInstanced(I[k], I[k + 1], I[k + 2], reinterpret_cast<const void*>(intptr_t(I[k + 3])), I[k + 4]);
        k += 6;
        break;
      }
      case BLIT:
        if (!(ref(fbs_, I[k], true) && ref(fbs_, I[k + 1], true))) return false;
        glBindFramebuffer(GL_READ_FRAMEBUFFER, get(fbs_, I[k]));
        glBindFramebuffer(GL_DRAW_FRAMEBUFFER, get(fbs_, I[k + 1]));
        glBlitFramebuffer(I[k + 2], I[k + 3], I[k + 4], I[k + 5], I[k + 6], I[k + 7], I[k + 8], I[k + 9], I[k + 10], I[k + 11]);
        glBindFramebuffer(GL_FRAMEBUFFER, fb_);
        k += 12;
        break;
      case PROGRAM_DELETE: {
        const int id = I[k++];
        if (!validId(id)) return false;
        if (program(id)) {
          if (prog_ == progs_[id].p) prog_ = 0;
          glDeleteProgram(progs_[id].p);
          progs_[id] = Program();
        }
        break;
      }
      case FRAME_END: break;
      default: return false;
    }
  }
  return true;
}
