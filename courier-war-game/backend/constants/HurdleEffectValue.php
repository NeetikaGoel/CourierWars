<?php
declare(strict_types=1);

//what an active hurdle does to the Courier, and which tiles it covers
class HurdleEffectValue
{
    public const BLOCK = 'block'; // tiles cannot be entered (a shield lets the Courier through once)
    public const SLOW = 'slow'; // entering a tile takes longer
    public const HAZARD = 'hazard'; // tiles can be entered but the Courier loses a life, then the hurdle is used up
    public const SIGNAL = 'signal'; // turns a traffic signal red: entering the junction while red costs a life
    public const MISDIRECT = 'misdirect'; // no movement effect, kept for a later version

    public const FOOTPRINT_ROAD = 'road'; // the full width of the road, a few tiles along it
    public const FOOTPRINT_JUNCTION = 'junction'; // every tile of the signal's junction
    public const FOOTPRINT_FEATURE = 'feature'; // every tile of the bridge, tunnel or shortcut

    public const TARGET_ROAD = 'road'; // any walkable tile
    public const TARGET_SIGNAL = 'signal'; // a junction that has a traffic signal
    public const TARGET_FEATURE = 'feature'; // a bridge, tunnel or shortcut tile
    public const TARGET_INTERSECTION = 'intersection'; // a junction or shortcut tile
}
