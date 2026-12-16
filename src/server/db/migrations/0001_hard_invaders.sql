CREATE TABLE `game_answers` (
	`game_id` text NOT NULL,
	`player_id` text NOT NULL,
	`question_index` integer NOT NULL,
	`option_id` text,
	`correct` integer NOT NULL,
	`points` integer NOT NULL,
	`ms` integer NOT NULL,
	PRIMARY KEY(`game_id`, `player_id`, `question_index`),
	FOREIGN KEY (`game_id`,`player_id`) REFERENCES `game_players`(`game_id`,`player_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `game_players` (
	`game_id` text NOT NULL,
	`player_id` text NOT NULL,
	`name` text NOT NULL,
	`score` integer NOT NULL,
	`correct_ms` integer NOT NULL,
	PRIMARY KEY(`game_id`, `player_id`),
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `games` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`questions` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE TABLE `quizzes` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`questions` text NOT NULL,
	`revision` integer NOT NULL,
	`updated_at` integer NOT NULL
);
