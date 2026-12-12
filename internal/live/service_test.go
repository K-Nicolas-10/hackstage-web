package live

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"connectrpc.com/connect/v2"
	"connectrpc.com/connect/v2/connecthttp"
	"google.golang.org/protobuf/types/known/timestamppb"

	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
)

func TestWatch(t *testing.T) {
	hub := NewHub()
	server := connect.NewServer()
	rpc.RegisterLiveServiceHandler(server, NewService(hub))
	mux := http.NewServeMux()
	connecthttp.Mount(mux, server)
	httpServer := httptest.NewServer(mux)
	defer httpServer.Close()

	first := &v1.WatchResponse{At: timestamppb.New(time.Unix(1, 0))}
	hub.Publish(first)
	client := rpc.NewLiveServiceClient(connect.NewClient(connecthttp.NewTransport(httpServer.Client(), httpServer.URL)))
	stream, err := client.Watch(t.Context(), &v1.WatchRequest{})
	if err != nil {
		t.Fatal(err)
	}
	got, err := stream.Receive()
	if err != nil || got.GetAt().GetSeconds() != 1 {
		t.Fatalf("first snapshot: got %v, %v", got, err)
	}
	hub.Publish(&v1.WatchResponse{At: timestamppb.New(time.Unix(2, 0))})
	got, err = stream.Receive()
	if err != nil || got.GetAt().GetSeconds() != 2 {
		t.Fatalf("second snapshot: got %v, %v", got, err)
	}
	hub.Close()
	if _, err := stream.Receive(); err == nil {
		t.Fatal("stream still open after Close")
	}
}
