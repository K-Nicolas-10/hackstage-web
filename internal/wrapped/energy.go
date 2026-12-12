package wrapped

import (
	"hash/fnv"
	"slices"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

// slotLength matches engine.EnergySlot. Importing engine here would create an import cycle.
const slotLength = 5 * time.Minute

// windowLength is the stretch the night's peak covers, about one set.
const windowLength = 30 * time.Minute

// energeticMin matches engine.EnergeticMin.
const energeticMin = 60

// slot is one five-minute energy total, in the shape of a recap_energy row.
type slot struct {
	at      time.Time
	stage   string
	energy  int64
	minutes int64
}

// peakWindow returns the 30 minutes with the most total energy, so a long dance beats one wild minute.
// It is nil without energy.
func peakWindow(slots []slot, night []*v1.SetSeen) *v1.EnergyPeak {
	var top struct {
		at, end         time.Time
		energy, minutes int64
		stage           string
	}
	for i, first := range slots {
		end := first.at.Add(windowLength)
		var energy, minutes, stageEnergy int64
		stage := ""
		for _, s := range slots[i:] {
			if !s.at.Before(end) {
				break
			}
			energy += s.energy
			minutes += s.minutes
			if s.energy > stageEnergy {
				stage, stageEnergy = s.stage, s.energy
			}
		}
		if energy > top.energy {
			top.at, top.end, top.energy, top.minutes, top.stage = first.at, end, energy, minutes, stage
		}
	}
	if top.energy == 0 {
		return nil
	}
	return peak(top.at, top.end, top.energy, top.minutes, top.stage, night)
}

// levels returns the mean energy of every five-minute slot from the first slot to the last, for the story's bar chart.
func levels(slots []slot) ([]uint32, time.Time) {
	if len(slots) == 0 {
		return nil, time.Time{}
	}
	from := slots[0].at
	out := make([]uint32, slots[len(slots)-1].at.Sub(from)/slotLength+1)
	for _, s := range slots {
		out[s.at.Sub(from)/slotLength] = uint32(s.energy / max(s.minutes, 1))
	}
	return out, from
}

// peak names the set that overlapped the stretch longest on its stage.
func peak(start, end time.Time, energy, minutes int64, stage string, night []*v1.SetSeen) *v1.EnergyPeak {
	out := &v1.EnergyPeak{
		StartsAt: timestamppb.New(start), EndsAt: timestamppb.New(end),
		Energy: uint32(energy / max(minutes, 1)), Stage: stage,
	}
	var longest time.Duration
	for _, s := range night {
		if s.Stage != stage {
			continue
		}
		from, to := s.StartsAt.AsTime(), s.EndsAt.AsTime()
		if start.After(from) {
			from = start
		}
		if end.Before(to) {
			to = end
		}
		overlap := to.Sub(from)
		if overlap > longest {
			out.Artist, longest = s.Artist, overlap
		}
	}
	return out
}

// simulateEnergy gives demo bracelets a repeatable energy per set, because simulated bracelets carry no accelerometer.
// Each visit slot takes the energy of the set on its stage, so peaks fall where the bracelet was. Other slots stay calm.
func simulateEnergy(id int64, zones []database.RecapZonesRow, sets []database.RecapSetsRow, visits []database.VisitEnergySlotsRow) []slot {
	for i := range sets {
		sets[i].Energy = int32(35 + noise(id, sets[i].Artist)%60)
	}
	byZone := map[string][3]int64{}
	var slots []slot
	for _, v := range visits {
		minutes := int64(min(v.Minutes, 5))
		if minutes < 1 {
			continue
		}
		level := 5 + noise(id, v.Stage)%15
		for _, s := range sets {
			if s.Stage == v.Stage && !v.SlotAt.Before(s.StartsAt) && v.SlotAt.Before(s.EndsAt) {
				// Each slot sways around the set's energy, so one moment of the set stands out.
				level = min(100, max(0, int64(s.Energy)+noise(id, s.Artist+v.SlotAt.String())%31-15))
				break
			}
		}
		slots = append(slots, slot{at: v.SlotAt, stage: v.Stage, energy: level * minutes, minutes: minutes})
		sum := byZone[v.Stage]
		energetic := int64(0)
		if level >= energeticMin {
			energetic = minutes
		}
		byZone[v.Stage] = [3]int64{sum[0] + level*minutes, sum[1] + minutes, sum[2] + energetic}
	}
	for i := range zones {
		if sum := byZone[zones[i].Name]; sum[1] > 0 {
			zones[i].Energy = int32(sum[0] / sum[1])
			zones[i].EnergeticMinutes = int32(sum[2])
		}
	}
	mergeSlots(&slots)
	return slots
}

// mergeSlots sorts the slots and adds up slots that share a start, like the recap_energy primary key does.
func mergeSlots(slots *[]slot) {
	s := *slots
	slices.SortStableFunc(s, func(a, b slot) int { return a.at.Compare(b.at) })
	out := s[:0]
	for _, v := range s {
		if n := len(out); n > 0 && out[n-1].at.Equal(v.at) {
			if v.energy > out[n-1].energy {
				out[n-1].stage = v.stage
			}
			out[n-1].energy += v.energy
			out[n-1].minutes += v.minutes
			continue
		}
		out = append(out, v)
	}
	*slots = out
}

func noise(id int64, key string) int64 {
	h := fnv.New32a()
	h.Write([]byte{byte(id), byte(id >> 8), byte(id >> 16), byte(id >> 24)})
	h.Write([]byte(key))
	return int64(h.Sum32())
}
