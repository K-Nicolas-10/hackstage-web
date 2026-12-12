-- name: GetSite :one
SELECT name, timezone, metres_per_px, width, height, image_version FROM site;

-- name: UpdateSite :exec
UPDATE site SET name=$1, timezone=$2, metres_per_px=$3;

-- name: GetImage :one
SELECT map_image, map_mime FROM site;

-- name: SetImage :exec
UPDATE site SET map_image=$1, map_mime=$2, width=$3, height=$4, image_version=image_version+1;

-- name: CreateZone :one
INSERT INTO zones(name,kind,color,capacity,polygon) VALUES ($1,$2,$3,$4,$5) RETURNING id;

-- name: UpdateZone :one
UPDATE zones SET name=$2,kind=$3,color=$4,capacity=$5,polygon=$6 WHERE id=$1 RETURNING id;

-- name: DeleteZone :execrows
DELETE FROM zones WHERE id=$1;

-- name: ConfigureGateway :execrows
UPDATE gateways SET x_m=$2,y_m=$3,zone_id=$4,rssi_1m=$5,path_loss_n=$6 WHERE id=$1;
