#include "VelaKeystore.h"

#include <apmf/iface/com/amazon/apmf/ICredential.h>
#include <apmf/iface/com/amazon/kepler/crypto/ICipherContextBuilder.h>
#include <apmf/iface/com/amazon/kepler/crypto/IDecryptionContext.h>
#include <apmf/iface/com/amazon/kepler/crypto/IEncryptionContext.h>
#include <apmf/iface/com/amazon/kepler/crypto/IGcmContextBuilder.h>
#include <apmf/iface/com/amazon/kepler/crypto/IKeyWithPurpose.h>
#include <apmf/iface/com/amazon/kepler/crypto/ISymmetricAlgorithm.h>
#include <apmf/iface/com/amazon/kepler/crypto/ISymmetricKeyBuilder.h>
#include <apmf/iface/com/amazon/kepler/keystore/BlockMode.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystoreKey.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystoreModule.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystoreSymmetricKeyBuilder.h>
#include <apmf/iface/com/amazon/kepler/keystore/NoSuchKeyError.h>
#include <apmf/iface/com/amazon/kepler/keystore/SecurityLevel.h>
#include <apmf/iface/com/amazon/kepler/security/IKeplerSecurityModule.h>

#include <array>
#include <cstdint>
#include <stdexcept>
#include <vector>

namespace vela {

namespace {

using apmf::iface::com::amazon::apmf::ICredential;
using apmf::iface::com::amazon::kepler::crypto::ICrypto;
using apmf::iface::com::amazon::kepler::crypto::IKeyWithPurpose;
using apmf::iface::com::amazon::kepler::crypto::ISymmetricAlgorithm;
using apmf::iface::com::amazon::kepler::crypto::ISymmetricKey;
using apmf::iface::com::amazon::kepler::keystore::BlockMode;
using apmf::iface::com::amazon::kepler::keystore::IKeystore;
using apmf::iface::com::amazon::kepler::keystore::IKeystoreModule;
using apmf::iface::com::amazon::kepler::keystore::NoSuchKeyError;
using apmf::iface::com::amazon::kepler::keystore::SecurityLevel;
using apmf::iface::com::amazon::kepler::security::IKeplerSecurityModule;

constexpr size_t kGcmIvBytes = 12;
constexpr int32_t kGcmTagBytes = 16;
constexpr const char* kEnvelopePrefix = "v1:";

std::string base64Encode(const uint8_t* data, size_t len) {
  static constexpr char kAlphabet[] =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((len + 2) / 3) * 4);
  size_t i = 0;
  while (i + 2 < len) {
    const uint32_t n = (static_cast<uint32_t>(data[i]) << 16) |
                       (static_cast<uint32_t>(data[i + 1]) << 8) |
                       static_cast<uint32_t>(data[i + 2]);
    out.push_back(kAlphabet[(n >> 18) & 0x3F]);
    out.push_back(kAlphabet[(n >> 12) & 0x3F]);
    out.push_back(kAlphabet[(n >> 6) & 0x3F]);
    out.push_back(kAlphabet[n & 0x3F]);
    i += 3;
  }
  if (i < len) {
    uint32_t n = static_cast<uint32_t>(data[i]) << 16;
    if (i + 1 < len) n |= static_cast<uint32_t>(data[i + 1]) << 8;
    out.push_back(kAlphabet[(n >> 18) & 0x3F]);
    out.push_back(kAlphabet[(n >> 12) & 0x3F]);
    out.push_back((i + 1 < len) ? kAlphabet[(n >> 6) & 0x3F] : '=');
    out.push_back('=');
  }
  return out;
}

std::vector<uint8_t> base64Decode(const std::string& input) {
  static constexpr std::array<int8_t, 256> kTable = []() {
    std::array<int8_t, 256> t{};
    for (auto& v : t) v = -1;
    for (int i = 0; i < 26; ++i) t['A' + i] = static_cast<int8_t>(i);
    for (int i = 0; i < 26; ++i) t['a' + i] = static_cast<int8_t>(26 + i);
    for (int i = 0; i < 10; ++i) t['0' + i] = static_cast<int8_t>(52 + i);
    t['+'] = 62;
    t['/'] = 63;
    return t;
  }();

  if (input.empty() || (input.size() % 4) != 0) {
    throw std::runtime_error("Invalid base64 payload length");
  }
  std::vector<uint8_t> out;
  out.reserve((input.size() / 4) * 3);
  for (size_t i = 0; i < input.size(); i += 4) {
    const unsigned char c0 = static_cast<unsigned char>(input[i]);
    const unsigned char c1 = static_cast<unsigned char>(input[i + 1]);
    const unsigned char c2 = static_cast<unsigned char>(input[i + 2]);
    const unsigned char c3 = static_cast<unsigned char>(input[i + 3]);
    const int8_t v0 = kTable[c0];
    const int8_t v1 = kTable[c1];
    if (v0 < 0 || v1 < 0) throw std::runtime_error("Invalid base64 character");
    const bool pad2 = (c2 == '=');
    const bool pad3 = (c3 == '=');
    if (pad2 && !pad3) throw std::runtime_error("Malformed base64 padding");
    if ((pad2 || pad3) && (i + 4 != input.size())) {
      throw std::runtime_error("Unexpected base64 padding");
    }
    const int8_t v2 = pad2 ? 0 : kTable[c2];
    const int8_t v3 = pad3 ? 0 : kTable[c3];
    if (v2 < 0 || v3 < 0) throw std::runtime_error("Invalid base64 character");
    const uint32_t n = (static_cast<uint32_t>(v0) << 18) |
                       (static_cast<uint32_t>(v1) << 12) |
                       (static_cast<uint32_t>(v2) << 6) |
                       static_cast<uint32_t>(v3);
    out.push_back(static_cast<uint8_t>((n >> 16) & 0xFF));
    if (!pad2) out.push_back(static_cast<uint8_t>((n >> 8) & 0xFF));
    if (!pad3) out.push_back(static_cast<uint8_t>(n & 0xFF));
  }
  return out;
}

template <typename Iface>
apmf::Ptr<Iface> findComponentInterface(
    const apmf::Ptr<apmf::iface::com::amazon::apmf::IProcess>& process,
    std::initializer_list<const char*> componentIds) {
  for (const char* id : componentIds) {
    try {
      auto component = process->getComponent(id);
      if (!component) continue;
      auto iface = component.template TryQueryInterface<Iface>();
      if (iface) return iface;
    } catch (...) {
      // Try next candidate component ID.
    }
  }
  return {};
}

std::string jsonEscape(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 8);
  for (char c : s) {
    if (c == '"' || c == '\\') {
      out.push_back('\\');
      out.push_back(c);
    } else if (c == '\n') {
      out += "\\n";
    } else if (c == '\r') {
      out += "\\r";
    } else {
      out.push_back(c);
    }
  }
  return out;
}

}  // namespace

VelaKeystore::VelaKeystore()
    : TM_API_NAMESPACE::KeplerTurboModule("VelaKeystore") {}

void VelaKeystore::aggregateMethods(
    TM_API_NAMESPACE::MethodAggregator<TM_API_NAMESPACE::KeplerTurboModule>&
        methodAggregator) const noexcept {
  methodAggregator.addMethod("isAvailable", 0, &VelaKeystore::isAvailable);
  methodAggregator.addMethod("getSecurityLevel", 0, &VelaKeystore::getSecurityLevel);
  methodAggregator.addMethod("getDiagnostics", 0, &VelaKeystore::getDiagnostics);
  methodAggregator.addMethod("seal", 3, &VelaKeystore::seal);
  methodAggregator.addMethod("unseal", 3, &VelaKeystore::unseal);
  methodAggregator.addMethod("deleteKey", 1, &VelaKeystore::deleteKey);
}

bool VelaKeystore::ensureInitializedLocked() {
  if (initAttempted_) return keystore_ && crypto_;
  initAttempted_ = true;
  try {
    auto const process = apmf::GetProcessObject();
    if (!process) {
      lastError_ = "APMF process object unavailable";
      return false;
    }

    auto security = findComponentInterface<IKeplerSecurityModule>(
        process, {"/com.amazon.kepler.security",
                  "/com.amazon.kepler.app_framework.security"});
    if (!security) {
      lastError_ = "IKeplerSecurityModule unavailable";
      return false;
    }

    auto cred = security->getCurrentContextCredential();
    if (!cred) {
      lastError_ = "Current context credential unavailable";
      return false;
    }

    auto keystoreModule = findComponentInterface<IKeystoreModule>(
        process, {"/com.amazon.kepler.keystore",
                  "/com.amazon.kepler.crypto.keystore"});
    if (!keystoreModule) {
      lastError_ = "IKeystoreModule unavailable";
      return false;
    }

    crypto_ = findComponentInterface<ICrypto>(
        process, {"/com.amazon.kepler.crypto",
                  "/com.amazon.kepler.keplercrypto"});
    if (!crypto_) {
      lastError_ = "ICrypto unavailable";
      return false;
    }

    try {
      keystore_ = keystoreModule->getMostSecurePrivateKeystore(cred);
    } catch (...) {
      keystore_ = keystoreModule->getFastestPrivateKeystore(cred);
    }
    if (!keystore_) {
      lastError_ = "Private keystore unavailable";
      crypto_.reset();
      return false;
    }

    auto level = keystore_->getSecurityLevel();
    if (level && level->value >= SecurityLevel::SECURITY_LEVEL_TEE.value) {
      securityLevel_ = "tee";
    } else {
      securityLevel_ = "software";
    }
    lastError_.clear();
    return true;
  } catch (const std::exception& ex) {
    lastError_ = ex.what();
    keystore_.reset();
    crypto_.reset();
    securityLevel_ = "unavailable";
    return false;
  } catch (...) {
    lastError_ = "Unknown keystore initialization failure";
    keystore_.reset();
    crypto_.reset();
    securityLevel_ = "unavailable";
    return false;
  }
}

apmf::Ptr<ISymmetricKey> VelaKeystore::getExistingKeyLocked(
    const std::string& keyAlias) {
  auto stored = keystore_->getKey(keyAlias);
  if (!stored) {
    throw std::runtime_error("Keystore returned empty key");
  }
  auto symKey = stored.TryQueryInterface<ISymmetricKey>();
  if (!symKey) {
    throw std::runtime_error("Stored key is not a symmetric key");
  }
  return symKey;
}

apmf::Ptr<ISymmetricKey> VelaKeystore::getOrCreateKeyLocked(
    const std::string& keyAlias) {
  try {
    return getExistingKeyLocked(keyAlias);
  } catch (const NoSuchKeyError&) {
    // Generate a new non-exportable AES-256-GCM key scoped to this app.
  }
  auto alg = crypto_->getSymmetricAlgorithmByName(ISymmetricAlgorithm::AES256);
  apmf::detail::Array<apmf::detail::String> purposes(2);
  purposes[0] = IKeyWithPurpose::ENCRYPT;
  purposes[1] = IKeyWithPurpose::DECRYPT;

  auto builder = keystore_->makeSymmetricKeyBuilder();
  builder->name(keyAlias);
  builder->addBlockMode(BlockMode::GCM);
  auto generated = builder->algorithm(alg)
                       ->bits(256)
                       ->purposes(purposes)
                       ->exportable(false)
                       ->buildGenerated();
  if (!generated) {
    throw std::runtime_error("Keystore failed to generate AES-256-GCM key");
  }
  return generated;
}

bool VelaKeystore::isAvailable() {
  std::lock_guard<std::mutex> lock(mu_);
  return ensureInitializedLocked();
}

std::string VelaKeystore::getSecurityLevel() {
  std::lock_guard<std::mutex> lock(mu_);
  ensureInitializedLocked();
  return securityLevel_;
}

std::string VelaKeystore::getDiagnostics() {
  std::lock_guard<std::mutex> lock(mu_);
  const bool ok = ensureInitializedLocked();
  return std::string("{\"available\":") + (ok ? "true" : "false") +
         ",\"securityLevel\":\"" + jsonEscape(securityLevel_) +
         "\",\"error\":\"" + jsonEscape(lastError_) + "\"}";
}

std::string VelaKeystore::seal(std::string keyAlias,
                               std::string aad,
                               std::string plaintext) {
  std::lock_guard<std::mutex> lock(mu_);
  if (!ensureInitializedLocked()) {
    throw std::runtime_error("VelaKeystore unavailable: " + lastError_);
  }
  if (keyAlias.empty()) {
    throw std::runtime_error("Key alias must not be empty");
  }

  auto symKey = getOrCreateKeyLocked(keyAlias);
  auto alg = crypto_->getSymmetricAlgorithmByName(ISymmetricAlgorithm::AES256);
  auto iv = crypto_->getRandom(static_cast<int32_t>(kGcmIvBytes));
  if (iv.size() != kGcmIvBytes) {
    throw std::runtime_error("Unexpected GCM IV length");
  }

  auto gcm = crypto_->makeGcmCipherContextBuilder(alg);
  gcm->iv(apmf::detail::ArrayView<uint8_t const>(iv.data(), iv.size()));
  gcm->tagLength(kGcmTagBytes);
  if (!aad.empty()) {
    gcm->additionalData(apmf::detail::ArrayView<uint8_t const>(
        reinterpret_cast<const uint8_t*>(aad.data()), aad.size()));
  }
  auto enc = gcm->key(symKey)->buildEncryptionContext();
  auto ciphertext = enc->encrypt(apmf::detail::ArrayView<uint8_t const>(
      reinterpret_cast<const uint8_t*>(plaintext.data()), plaintext.size()));

  return std::string(kEnvelopePrefix) +
         base64Encode(iv.data(), iv.size()) + ":" +
         base64Encode(ciphertext.data(), ciphertext.size());
}

std::string VelaKeystore::unseal(std::string keyAlias,
                                 std::string aad,
                                 std::string envelope) {
  std::lock_guard<std::mutex> lock(mu_);
  if (!ensureInitializedLocked()) {
    throw std::runtime_error("VelaKeystore unavailable: " + lastError_);
  }
  if (keyAlias.empty()) {
    throw std::runtime_error("Key alias must not be empty");
  }
  constexpr size_t prefixLen = 3;  // "v1:"
  if (envelope.size() <= prefixLen ||
      envelope.compare(0, prefixLen, kEnvelopePrefix) != 0) {
    throw std::runtime_error("Unsupported secret envelope version");
  }
  const size_t sep = envelope.find(':', prefixLen);
  if (sep == std::string::npos || sep == prefixLen || sep + 1 >= envelope.size()) {
    throw std::runtime_error("Malformed secret envelope");
  }

  const auto iv = base64Decode(envelope.substr(prefixLen, sep - prefixLen));
  const auto ciphertext = base64Decode(envelope.substr(sep + 1));
  if (iv.size() != kGcmIvBytes) {
    throw std::runtime_error("Invalid secret IV length");
  }
  if (ciphertext.size() < static_cast<size_t>(kGcmTagBytes)) {
    throw std::runtime_error("Truncated secret ciphertext");
  }

  auto symKey = getExistingKeyLocked(keyAlias);
  auto alg = crypto_->getSymmetricAlgorithmByName(ISymmetricAlgorithm::AES256);
  auto gcm = crypto_->makeGcmCipherContextBuilder(alg);
  gcm->iv(apmf::detail::ArrayView<uint8_t const>(iv.data(), iv.size()));
  gcm->tagLength(kGcmTagBytes);
  if (!aad.empty()) {
    gcm->additionalData(apmf::detail::ArrayView<uint8_t const>(
        reinterpret_cast<const uint8_t*>(aad.data()), aad.size()));
  }
  auto dec = gcm->key(symKey)->buildDecryptionContext();
  auto plaintext = dec->decrypt(apmf::detail::ArrayView<uint8_t const>(
      ciphertext.data(), ciphertext.size()));
  return std::string(reinterpret_cast<const char*>(plaintext.data()),
                     plaintext.size());
}

bool VelaKeystore::deleteKey(std::string keyAlias) {
  std::lock_guard<std::mutex> lock(mu_);
  if (!ensureInitializedLocked() || keyAlias.empty()) return false;
  try {
    auto key = keystore_->getKey(keyAlias);
    if (!key) return false;
    keystore_->removeKey(key);
    return true;
  } catch (const NoSuchKeyError&) {
    return false;
  }
}

}  // namespace vela
