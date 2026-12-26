package media

// UnpremulScaleLUT stores fixed-point 24-bit scale factors ceil(255 * 2^24 / a)
// for converting premultiplied RGB bytes back to straight alpha.
var UnpremulScaleLUT = func() [256]uint32 {
	var t [256]uint32
	for a := 1; a < 255; a++ {
		// Fixed-point 24-bit ceil(255 * 2^24 / a) matches (v*255 + a/2)/a for all v<=255, a in [1..254].
		t[a] = ((255 << 24) + uint32(a) - 1) / uint32(a)
	}
	return t
}()

// UnpremulBiasLUT stores the rounding bias matched with UnpremulScaleLUT.
var UnpremulBiasLUT = func() [256]uint32 {
	var t [256]uint32
	for a := 1; a < 255; a++ {
		t[a] = ((uint32(a/2) << 24) + uint32(a) - 1) / uint32(a)
	}
	return t
}()

// UnpremultiplyByte converts a premultiplied channel byte c with alpha a to straight alpha.
func UnpremultiplyByte(c, a uint8) uint8 {
	if a == 255 {
		return c
	}
	if a == 0 {
		return 0
	}
	v := (uint64(c)*uint64(UnpremulScaleLUT[a]) + uint64(UnpremulBiasLUT[a])) >> 24
	if v > 255 {
		return 255
	}
	return uint8(v) // #nosec G115 -- clamped to <= 255 above.
}
