package auth

import (
	"strings"
	"testing"
)

func TestPassword(t *testing.T) {
	password := []byte("correct horse battery")
	hash, err := HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(hash, "$argon2id$v=19$m=65536,t=3,p=4$") {
		t.Fatalf("unexpected hash format: %s", hash)
	}
	if !verifyPassword(hash, password) {
		t.Fatal("correct password rejected")
	}
	if verifyPassword(hash, []byte("wrong horse battery")) {
		t.Fatal("wrong password accepted")
	}
	if other, _ := HashPassword(password); other == hash {
		t.Fatal("hashes share a salt")
	}
}

func TestPasswordLength(t *testing.T) {
	for _, n := range []int{MinPasswordLen - 1, MaxPasswordLen + 1} {
		if _, err := HashPassword([]byte(strings.Repeat("a", n))); err != ErrPasswordLength {
			t.Fatalf("length %d: got %v, want ErrPasswordLength", n, err)
		}
	}
}

func TestVerifyMalformedHash(t *testing.T) {
	password := []byte("correct horse battery")
	for _, hash := range []string{
		"",
		"$2a$10$abcdefghijklmnopqrstuuJ6ewc7m0x0dPZ5mWzN8GvbGmHVqvx0K",
		"$argon2i$v=19$m=8,t=1,p=1$c2FsdHNhbHQ$a2V5",
		"$argon2id$v=16$m=8,t=1,p=1$c2FsdHNhbHQ$a2V5",
		"$argon2id$v=19$m=8,t=0,p=1$c2FsdHNhbHQ$a2V5",
		"$argon2id$v=19$m=8,t=1,p=1$!$a2V5",
		"$argon2id$v=19$m=8,t=1,p=1$c2FsdHNhbHQ$",
	} {
		if verifyPassword(hash, password) {
			t.Fatalf("malformed hash %q accepted", hash)
		}
	}
}
