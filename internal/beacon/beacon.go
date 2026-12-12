// Package beacon computes the rotating tags that bracelets advertise instead of their IDs.
// See docs/adr/0008-rotating-bracelet-tags.md.
package beacon

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"time"
)

const (
	KeySize = 16
	TagSize = 8
	// BootJump is the counter step a bracelet takes at boot. It saves its counter every BootJump rotations,
	// so a reboot never reuses a counter.
	BootJump = 64
	// Lookahead is how many counters past the last seen one the server accepts.
	Lookahead = 1024
	// RotationInterval is the firmware rotation period. The server does not depend on it.
	RotationInterval = 15 * time.Minute

	CompanyID = 0xFFFF
	Version   = 0x02
)

type Tag [TagSize]byte

// NewKey panics if the system random source fails, like crypto/rand.Read.
func NewKey() []byte {
	key := make([]byte, KeySize)
	rand.Read(key)
	return key
}

// Compute returns the tag a bracelet advertises at counter, and the byte that seals its battery percent.
func Compute(key []byte, counter uint32) (Tag, byte) {
	mac := hmac.New(sha256.New, key)
	msg := binary.BigEndian.AppendUint32([]byte("HSv2"), counter)
	mac.Write(msg)
	sum := mac.Sum(nil)
	return Tag(sum[:TagSize]), sum[TagSize]
}

// ManufacturerData returns the 14 bytes after the length and type of the manufacturer-specific AD structure.
func ManufacturerData(tag Tag, sealedBattery byte) []byte {
	b := binary.LittleEndian.AppendUint16(nil, CompanyID)
	b = append(b, 'H', 'S', Version)
	b = append(b, tag[:]...)
	return append(b, sealedBattery)
}

// AdvertisingData returns the full legacy advertising payload: a flags AD structure, then the manufacturer data.
func AdvertisingData(tag Tag, sealedBattery byte) []byte {
	data := ManufacturerData(tag, sealedBattery)
	return append([]byte{0x02, 0x01, 0x06, byte(len(data) + 1), 0xFF}, data...)
}
