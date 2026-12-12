package main

import (
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"

	"github.com/bmardale/hackstage-web/internal/simulate"
)

// secrets holds what provision issues: gateway tokens and the flash state of every bracelet.
type secrets struct {
	Gateways  map[string]string `json:"gateways"`
	Bracelets []braceletSecret  `json:"bracelets"`
}

type braceletSecret struct {
	ID      int64  `json:"id"`
	Key     string `json:"key"`
	Counter uint32 `json:"counter"`
}

func readSecrets(path string) (*secrets, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var s secrets
	if err := json.Unmarshal(data, &s); err != nil {
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	return &s, nil
}

func (s *secrets) write(path string) error {
	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, append(data, '\n'), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func (s *secrets) keys() ([]simulate.BraceletKey, error) {
	keys := make([]simulate.BraceletKey, len(s.Bracelets))
	for i, b := range s.Bracelets {
		key, err := hex.DecodeString(b.Key)
		if err != nil {
			return nil, fmt.Errorf("bracelet %d: bad key: %w", b.ID, err)
		}
		keys[i] = simulate.BraceletKey{ID: b.ID, Key: key, Counter: b.Counter}
	}
	return keys, nil
}

func (s *secrets) setKeys(keys []simulate.BraceletKey) {
	s.Bracelets = make([]braceletSecret, len(keys))
	for i, k := range keys {
		s.Bracelets[i] = braceletSecret{ID: k.ID, Key: hex.EncodeToString(k.Key), Counter: k.Counter}
	}
}

func (s *secrets) check(scenario *simulate.Scenario, path string) error {
	for _, g := range scenario.Gateways {
		if s.Gateways[g.ID] == "" {
			return fmt.Errorf("no token for %s in %s: run simulate provision", g.ID, path)
		}
	}
	if len(s.Bracelets) == 0 {
		return errors.New("no bracelets in " + path + ": run simulate provision")
	}
	return nil
}
