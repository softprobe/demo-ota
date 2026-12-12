<?php

declare(strict_types=1);

use Slim\Factory\AppFactory;

require __DIR__ . '/vendor/autoload.php';
require __DIR__ . '/travel_ota.php';

$app = AppFactory::create();
$app->addErrorMiddleware(false, true, false);
$ota = new TravelOta();
$ota->registerRoutes($app);
$app->run();
