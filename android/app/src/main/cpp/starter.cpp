// Starts Node.js inside the filter process. It can only be started once per process.
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <jni.h>
#include <string>
#include <unistd.h>
#include <vector>
#include "node.h"

extern "C" JNIEXPORT jint JNICALL
Java_app_adswatter_FilterService_run(JNIEnv *env, jclass, jobjectArray args, jstring home) {
  const char *h = env->GetStringUTFChars(home, nullptr);
  setenv("HOME", h, 1);
  setenv("TMPDIR", h, 1);
  // Android throws away what a program prints. Node.js explains there why it stopped, so keep it.
  const int out = open((std::string(h) + "/filter.txt").c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0600);
  if (out >= 0) { dup2(out, 1); dup2(out, 2); close(out); }
  env->ReleaseStringUTFChars(home, h);
  // Node.js wants all arguments one after another in one piece of memory.
  std::string all;
  std::vector<size_t> starts;
  const jsize n = env->GetArrayLength(args);
  for (jsize i = 0; i < n; i++) {
    auto s = static_cast<jstring>(env->GetObjectArrayElement(args, i));
    const char *c = env->GetStringUTFChars(s, nullptr);
    starts.push_back(all.size());
    all.append(c).push_back('\0');
    env->ReleaseStringUTFChars(s, c);
    env->DeleteLocalRef(s);
  }
  std::vector<char *> argv;
  for (size_t at : starts) argv.push_back(all.data() + at);
  argv.push_back(nullptr);
  return node::Start(static_cast<int>(n), argv.data());
}
