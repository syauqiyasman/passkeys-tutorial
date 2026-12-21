docker exec -it passkeys-tutorial-db-1 mysql -u root -p -D webauthn_db \
  -e 'SELECT * FROM users; SELECT * FROM credentials;'
