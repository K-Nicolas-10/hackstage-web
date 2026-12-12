package site

import (
	"bytes"
	"image"
	"image/jpeg"
	"image/png"
	"testing"
)

func TestImage(t *testing.T) {
	for _, test := range []struct {
		mime   string
		encode func(*bytes.Buffer) error
	}{
		{"image/png", func(b *bytes.Buffer) error { return png.Encode(b, image.NewGray(image.Rect(0, 0, 20, 10))) }},
		{"image/jpeg", func(b *bytes.Buffer) error { return jpeg.Encode(b, image.NewGray(image.Rect(0, 0, 20, 10)), nil) }},
		{"image/svg+xml", func(b *bytes.Buffer) error {
			b.WriteString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"/>`)
			return nil
		}},
	} {
		t.Run(test.mime, func(t *testing.T) {
			var buf bytes.Buffer
			if err := test.encode(&buf); err != nil {
				t.Fatal(err)
			}
			img, err := Image(buf.Bytes())
			if err != nil || img.MapMime != test.mime || img.Width != 20 || img.Height != 10 || !bytes.Equal(img.MapImage, buf.Bytes()) {
				t.Fatalf("image: %v, %v", img, err)
			}
		})
	}
}

func TestRejectInvalidImage(t *testing.T) {
	for _, data := range [][]byte{nil, []byte("<html/>"), []byte("<svg/>"), []byte(`<svg width="NaN" height="10"/>`), []byte(`<svg width="80000" height="20"/>`), make([]byte, (20<<20)+1)} {
		if _, err := Image(data); err == nil {
			t.Errorf("accepted invalid image of %d bytes", len(data))
		}
	}
}
