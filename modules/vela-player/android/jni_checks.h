#pragma once
#include <jni.h>

#ifdef __cplusplus
extern "C" {
#endif
static inline jboolean velaClearJniException(JNIEnv *env) {
#ifdef __cplusplus
  if (!env->ExceptionCheck()) return JNI_FALSE;
  env->ExceptionClear();
#else
  if (!(*env)->ExceptionCheck(env)) return JNI_FALSE;
  (*env)->ExceptionClear(env);
#endif
  return JNI_TRUE;
}
#ifdef __cplusplus
}
#endif
