package app.ether.vela.artwork

// Run with ArtworkDecode.kt using kotlinc and the JVM, without Android or Glide.
fun main() {
  check(artworkDecode(181, 271, 9, 1.5f) == ArtworkDecode(181, 271, 9))
  val poster = artworkDecode(240, 360, 12, 2f)
  check(poster == ArtworkDecode(240, 360, 12))
  check(artworkDecode(400, 600, 20, 533f / 160f) == poster)
  check(artworkDecode(541, 301, 0, 3f) == ArtworkDecode(361, 201, 0))
  check(artworkDecode(1, 1, 1, 5f) == ArtworkDecode(1, 1, 1))
  // A phone or tablet held close keeps full density.
  check(artworkDecode(400, 600, 20, 3.5f, distant = false) == ArtworkDecode(400, 600, 20))
}
