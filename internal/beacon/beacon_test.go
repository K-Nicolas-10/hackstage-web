package beacon

import (
	"encoding/hex"
	"testing"
)

// The firmware repo uses these vectors to check its implementation.
func TestComputeVectors(t *testing.T) {
	key, _ := hex.DecodeString("000102030405060708090a0b0c0d0e0f")
	tests := []struct {
		counter uint32
		tag     string
		mask    byte
	}{
		{0, "8f1e5ca5ef4f2311", 0x31},
		{1, "8feb3f77a4ac9b0e", 0xf9},
		{64, "e5dea79451bf89cb", 0x3f},
		{65, "b24dcaa3978f21cc", 0x4d},
		{128, "58962054e1ec4447", 0x01},
		{4294967295, "9b06e0df69bc66e5", 0x9d},
	}
	for _, tt := range tests {
		tag, mask := Compute(key, tt.counter)
		if hex.EncodeToString(tag[:]) != tt.tag || mask != tt.mask {
			t.Errorf("counter %d: got tag %x mask %#02x, want %s %#02x", tt.counter, tag, mask, tt.tag, tt.mask)
		}
	}
}

func TestAdvertisingData(t *testing.T) {
	key, _ := hex.DecodeString("000102030405060708090a0b0c0d0e0f")
	tag, mask := Compute(key, 0)
	got := hex.EncodeToString(AdvertisingData(tag, 87^mask))
	if want := "0201060fffffff4853028f1e5ca5ef4f231166"; got != want {
		t.Fatalf("got %s, want %s", got, want)
	}
}
