package main

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/mail"
	"os"
	"strings"

	"golang.org/x/term"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/config"
	"github.com/bmardale/hackstage-web/internal/database"
)

func main() {
	if err := run(context.Background(), os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	usage := errors.New("usage: accounts list | (create|role) EMAIL (admin|viewer) | (reset|disable|enable) EMAIL")
	if len(args) == 0 {
		return usage
	}
	action := args[0]
	var update database.UpdateAccountParams
	switch action {
	case "list":
		if len(args) != 1 {
			return usage
		}
	case "create", "role":
		if len(args) != 3 || (args[2] != "admin" && args[2] != "viewer") {
			return usage
		}
		update.Role = &args[2]
	case "reset", "disable", "enable":
		if len(args) != 2 {
			return usage
		}
		if action != "reset" {
			enabled := action == "enable"
			update.Enabled = &enabled
		}
	default:
		return usage
	}
	if action != "list" {
		update.Email = auth.NormalizeEmail(args[1])
		addr, err := mail.ParseAddress(update.Email)
		if err != nil || addr.Address != update.Email {
			return errors.New("invalid email")
		}
	}
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	pool, err := database.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	q := database.New(pool)
	if action == "list" {
		rows, err := q.ListAccounts(ctx)
		if err != nil {
			return err
		}
		for _, row := range rows {
			fmt.Printf("%s\t%s\tenabled=%t\n", row.Email, row.Role, row.Enabled)
		}
		return nil
	}
	if action == "create" || action == "reset" {
		hash, err := readHash()
		if err != nil {
			return err
		}
		update.PasswordHash = &hash
	}
	if action == "create" {
		return q.CreateAccount(ctx, database.CreateAccountParams{Email: update.Email, Role: *update.Role, PasswordHash: *update.PasswordHash})
	}
	n, err := q.UpdateAccount(ctx, update)
	if err != nil {
		return err
	}
	if n == 0 {
		return errors.New("account not found")
	}
	return nil
}

func readHash() (string, error) {
	if !term.IsTerminal(int(os.Stdin.Fd())) {
		line, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return "", err
		}
		password := []byte(strings.TrimRight(line, "\r\n"))
		if len(password) < auth.MinPasswordLen || len(password) > auth.MaxPasswordLen {
			return "", auth.ErrPasswordLength
		}
		return auth.HashPassword(password)
	}
	read := func(prompt string) ([]byte, error) {
		fmt.Fprint(os.Stderr, prompt)
		password, err := term.ReadPassword(int(os.Stdin.Fd()))
		fmt.Fprintln(os.Stderr)
		return password, err
	}
	password, err := read(fmt.Sprintf("Password (%d–%d bytes): ", auth.MinPasswordLen, auth.MaxPasswordLen))
	if err != nil {
		return "", err
	}
	if len(password) < auth.MinPasswordLen || len(password) > auth.MaxPasswordLen {
		return "", auth.ErrPasswordLength
	}
	confirm, err := read("Confirm password: ")
	if err != nil {
		return "", err
	}
	if !bytes.Equal(password, confirm) {
		return "", errors.New("passwords do not match")
	}
	return auth.HashPassword(password)
}
