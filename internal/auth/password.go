package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/crypto/argon2"
)

const (
	MinPasswordLen = 12
	// MaxPasswordLen caps the work an unauthenticated login request can cause.
	MaxPasswordLen = 1024
)

var ErrPasswordLength = fmt.Errorf("password must be %d–%d bytes", MinPasswordLen, MaxPasswordLen)

type argonParams struct {
	memory  uint32
	time    uint32
	threads uint8
}

// Parameters follow the second recommended option of RFC 9106, section 4.
var currentParams = argonParams{memory: 64 * 1024, time: 3, threads: 4}

const (
	saltLen = 16
	keyLen  = 32
)

// HashPassword returns an Argon2id hash in PHC string format.
func HashPassword(password []byte) (string, error) {
	if len(password) < MinPasswordLen || len(password) > MaxPasswordLen {
		return "", ErrPasswordLength
	}
	salt := make([]byte, saltLen)
	rand.Read(salt)
	key := argon2.IDKey(password, salt, currentParams.time, currentParams.memory, currentParams.threads, keyLen)
	b64 := base64.RawStdEncoding
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version,
		currentParams.memory, currentParams.time, currentParams.threads,
		b64.EncodeToString(salt), b64.EncodeToString(key)), nil
}

// verifyPassword uses the parameters stored in hash, so old hashes still verify after a parameter change.
func verifyPassword(hash string, password []byte) bool {
	params, salt, key, err := decodeHash(hash)
	if err != nil {
		return false
	}
	got := argon2.IDKey(password, salt, params.time, params.memory, params.threads, uint32(len(key)))
	return subtle.ConstantTimeCompare(got, key) == 1
}

var errMalformedHash = errors.New("malformed argon2id hash")

func decodeHash(hash string) (params argonParams, salt, key []byte, err error) {
	parts := strings.Split(hash, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" || parts[2] != fmt.Sprintf("v=%d", argon2.Version) {
		return params, nil, nil, errMalformedHash
	}
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &params.memory, &params.time, &params.threads); err != nil {
		return params, nil, nil, errMalformedHash
	}
	if params.time == 0 || params.threads == 0 {
		return params, nil, nil, errMalformedHash
	}
	b64 := base64.RawStdEncoding
	if salt, err = b64.DecodeString(parts[4]); err != nil {
		return params, nil, nil, errMalformedHash
	}
	if key, err = b64.DecodeString(parts[5]); err != nil || len(key) == 0 {
		return params, nil, nil, errMalformedHash
	}
	return params, salt, key, nil
}
