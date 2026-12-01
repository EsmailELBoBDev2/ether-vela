#ifndef VELA_KEYSTORE_TURBOMODULE_H
#define VELA_KEYSTORE_TURBOMODULE_H

#include "Kepler/turbomodule/KeplerTurboModule.h"
#include <apmf/apmf_base.h>
#include <apmf/process.h>
#include <apmf/ptr.h>

#include <apmf/iface/com/amazon/kepler/crypto/ICrypto.h>
#include <apmf/iface/com/amazon/kepler/crypto/ISymmetricKey.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystore.h>

#include <mutex>
#include <string>

#define TM_API_NAMESPACE com::amazon::kepler::turbomodule

namespace vela {

class VelaKeystore : public TM_API_NAMESPACE::KeplerTurboModule {
 public:
  VelaKeystore();

  void aggregateMethods(
      TM_API_NAMESPACE::MethodAggregator<TM_API_NAMESPACE::KeplerTurboModule>&
          methodAggregator) const noexcept override;

  bool isAvailable();
  std::string getSecurityLevel();
  std::string getDiagnostics();
  std::string seal(std::string keyAlias, std::string aad, std::string plaintext);
  std::string unseal(std::string keyAlias, std::string aad, std::string envelope);
  bool deleteKey(std::string keyAlias);

 private:
  bool ensureInitializedLocked();
  apmf::Ptr<apmf::iface::com::amazon::kepler::crypto::ISymmetricKey>
  getOrCreateKeyLocked(const std::string& keyAlias);
  apmf::Ptr<apmf::iface::com::amazon::kepler::crypto::ISymmetricKey>
  getExistingKeyLocked(const std::string& keyAlias);

  std::mutex mu_;
  bool initAttempted_ = false;
  apmf::Ptr<apmf::iface::com::amazon::kepler::keystore::IKeystore> keystore_;
  apmf::Ptr<apmf::iface::com::amazon::kepler::crypto::ICrypto> crypto_;
  std::string securityLevel_ = "unavailable";
  std::string lastError_;
};

}  // namespace vela

#endif  // VELA_KEYSTORE_TURBOMODULE_H
