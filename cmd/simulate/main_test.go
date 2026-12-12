package main

import "testing"

func TestDemoScenario(t *testing.T) {
	if _, err := loadScenario(""); err != nil {
		t.Fatal(err)
	}
}
