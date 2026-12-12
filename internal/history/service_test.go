package history

import (
	"testing"
	"time"

	"connectrpc.com/connect/v2"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

func TestFramesKeepUnassignedDotsAndResetCounts(t *testing.T) {
	zone := int64(7)
	at := time.Unix(1000, 0)
	got := frames([]database.Position{
		{At: at, BraceletID: 1, ZoneID: &zone},
		{At: at, BraceletID: 2, ZoneID: &zone},
		{At: at.Add(10 * time.Second), BraceletID: 2, XM: 4, YM: 5, RadiusM: 3},
	})
	if len(got) != 2 || len(got[0].Zones) != 1 || got[0].Zones[0].Count != 2 || len(got[1].Zones) != 0 || len(got[1].Bracelets) != 1 {
		t.Fatalf("frames: %v", got)
	}
	b := got[1].Bracelets[0]
	if b.ZoneId != 0 || b.BraceletId != 2 || b.XM != 4 || b.YM != 5 || b.RadiusM != 3 {
		t.Fatalf("bracelet: %v", b)
	}
}

func TestInvalidWindows(t *testing.T) {
	s := New(nil, false)
	at := time.Unix(1000, 0)
	from := timestamppb.New(at)
	for _, r := range []*v1.GetFramesRequest{
		{}, {From: from, To: from}, {From: from, To: timestamppb.New(at.Add(-time.Second))},
		{From: from, To: timestamppb.New(at.Add(1510 * time.Second))},
		{From: from, To: timestamppb.New(at.Add(time.Minute)), StepSeconds: 1},
	} {
		if _, err := s.GetFrames(t.Context(), r); connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Errorf("%v returned %v", r, err)
		}
	}
	if _, err := s.GetActivity(t.Context(), &v1.GetActivityRequest{From: from, To: timestamppb.New(at.Add(9 * time.Hour)), StepSeconds: 120}); connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatal(err)
	}
}
