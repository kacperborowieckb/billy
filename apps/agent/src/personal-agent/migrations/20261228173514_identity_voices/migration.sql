UPDATE `owner_preferences`
SET `value` = CASE `value`
	WHEN '"chill"' THEN '"friendly"'
	WHEN '"sharp"' THEN '"professional"'
	WHEN '"cheeky"' THEN '"witty"'
	ELSE `value`
END
WHERE `key` = 'identity_preset';
